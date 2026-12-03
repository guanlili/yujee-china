#!/usr/bin/env bash
# 49.232 单机每日巡检(只读;WARN 经飞书群机器人告警,不阻断部署)。
# 输出统一进 /var/log/yujee-cron.log,格式带 PATROL 前缀与 [OK]/[WARN] 标记,
# 事后 grep PATROL 即可对账"哪天出过什么事"。
# 巡检项:
#   1. yujee compose 项目的容器状态(running 数 / 非 healthy 数)
#   2. 各容器内存占用快照(design-agent 单机内存态,OOM 重启丢会话 —— 重点盯)
#   3. 过去 24h 各容器日志 error 计数(web=pino JSON,engine=structlog,宽松 grep)
#   4. 根盘使用率
# 告警(2026-11-05 P1):本轮出现 [WARN] 时,结尾把全部 WARN 汇总成一条飞书群
# 机器人消息发出(一轮一条,避免刷屏);webhook 未配置则只打日志。
# 退出语义保持不变:本脚本永远以 0 结束(只读巡检,deploy 的成败由其后续
# 冒烟测试决定,见 deploy-from-git.sh;巡检告警失败绝不让 deploy 红)。
set -uo pipefail   # 故意不用 -e:单项失败不应中断其余巡检项

LOG_PREFIX="PATROL $(date '+%F %T')"
HOST_TAG="$(hostname 2>/dev/null || echo unknown-host)"
TIME_TAG="$(date '+%F %T')"
WARN_LINES=()   # 本轮巡检收集到的 [WARN] 正文行,结尾统一发一条飞书

# ── 告警:飞书群机器人 webhook 解析 + 发送 ──────────────────────
# 两种调用方式都能定位仓库根:deploy-from-git.sh 在仓库根执行(cwd 正确),
# crontab 用绝对路径调(此时 cwd 可能是 $HOME),故一律从脚本自身位置反推。
# 脚本位于 deploy/china/bin/,回仓库根需上溯三层:bin→china→deploy→repo。
PATROL_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$PATROL_DIR/../../.." && pwd)"

alert() {
  local msg="$1" webhook=""
  # 取值优先级:环境变量 → env/single.env 里的同名字段。
  if [ -n "${FEISHU_ALERT_WEBHOOK:-}" ]; then
    webhook="$FEISHU_ALERT_WEBHOOK"
  elif [ -f "$REPO_ROOT/deploy/china/env/single.env" ]; then
    webhook=$(grep -m1 '^FEISHU_ALERT_WEBHOOK=' "$REPO_ROOT/deploy/china/env/single.env" 2>/dev/null | cut -d= -f2-)
  fi
  if [ -z "$webhook" ]; then
    echo "$LOG_PREFIX [SKIP] alert: FEISHU_ALERT_WEBHOOK 未配置"
    return 0
  fi
  # 告警失败绝不影响巡检/部署。JSON 一律由 python3 json.dumps 序列化,不手工拼串:
  # HOST_TAG(hostname)与 WARN 行里的容器名都可能含双引号/反斜杠,拼串会产出非法 JSON。
  # 文本内保留字面 \n(飞书 text 消息渲染成换行);三个值经环境变量传入,不进 argv。
  local payload
  payload=$(HOST_TAG="$HOST_TAG" TIME_TAG="$TIME_TAG" MSG="$msg" python3 -c '
import json, os
text = "[yujee-cn 巡检告警] host=%s time=%s\\n%s" % (
    os.environ["HOST_TAG"], os.environ["TIME_TAG"], os.environ["MSG"],
)
print(json.dumps({"msg_type": "text", "content": {"text": text}}))
')
  curl -fsS -m 10 -X POST "$webhook" \
    -H 'Content-Type: application/json' \
    -d "$payload" || true
}

# 打一行 PATROL 日志;tag=WARN 时收集进 WARN_LINES,结尾统一告警。
patrol_line() {
  local tag="$1"; shift
  echo "$LOG_PREFIX $*"
  if [ "$tag" = "WARN" ]; then
    WARN_LINES+=("$*")
  fi
}

# ── 1. 容器状态 ────────────────────────────────────────────────
TOTAL=$(docker ps -a --filter label=com.docker.compose.project=yujee --format '{{.Names}}' | wc -l)
RUNNING=$(docker ps --filter label=com.docker.compose.project=yujee --format '{{.Names}}' | wc -l)
UNHEALTHY=$(docker ps --filter label=com.docker.compose.project=yujee --filter health=unhealthy --filter health=starting --format '{{.Names}}' | tr '\n' ' ')
if [ "$RUNNING" -eq "$TOTAL" ] && [ -z "$UNHEALTHY" ]; then
  patrol_line OK "containers [OK] $RUNNING/$TOTAL running"
else
  patrol_line WARN "containers [WARN] running=$RUNNING/$TOTAL unhealthy='$UNHEALTHY'"
fi

# ── 2. 内存快照(%:容器用量占其 limit)────────────────────────
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' \
  | grep '^yujee-' | while read -r name usage rest; do
    echo "$LOG_PREFIX mem $name ${usage%%/*}"  # 只记绝对用量,limit 在 compose 里
  done

# ── 3. 24h error 计数 ─────────────────────────────────────────
for c in $(docker ps --filter label=com.docker.compose.project=yujee --format '{{.Names}}'); do
  ERRS=$(docker logs --since 24h "$c" 2>&1 | grep -ci -m 2001 'error' || true)
  FLAG=OK; [ "${ERRS:-0}" -gt 100 ] && FLAG=WARN
  patrol_line "$FLAG" "errcount [$FLAG] $c errors_24h=${ERRS:-0}"
done

# ── 4. 磁盘 ──────────────────────────────────────────────────
USE=$(df -h / | awk 'NR==2 {gsub("%","",$5); print $5}')
FLAG=OK; [ "$USE" -ge 80 ] && FLAG=WARN
patrol_line "$FLAG" "disk [$FLAG] root_use=${USE}%"

# ── 5. 应用层探针(2026-11-10)─────────────────────────────────
# 容器 healthy ≠ 业务可用。2026-11-09 的事故里五个容器全 healthy、24h error
# 计数为 0,但 COS 桶是私有的,缩略图/封面/分享照片/PDF 的直链全部 403,页面
# 在而图片全挂 —— 上面四项(容器/内存/errcount/磁盘)一个都查不出来。
# 这里补两条只读探针,专测"字节到底能不能拿到":
#   1) /api/v1/health?deep=1 必须 200,且 body 含 "db":"ok"
#   2) 取库里最近一条相册的封面 key,走 /api/v1/assets 必须 302,跟随后必须
#      200 + image/*。cover-thumbs/ 是公开前缀,无需登录,匿名 curl 即可 ——
#      它覆盖的正是"签名 → 302 → COS 直拉"这条链路。
# 站点可用 PATROL_SITE 覆盖(默认线上正式域名;本地调试可指 127.0.0.1)。
SITE="${PATROL_SITE:-https://outman.press}"
# 2026-12-03:改成 deep=1。此前打的是浅 health(只回进程存活),所以 11-24~12-03
# web 连不上库的八天里,这一项天天 [OK] —— 数据库挂了它也是 200。
# 现在 deep 会真发一条 select 1,库不可达时返回 503 + DB_UNAVAILABLE。
HC=$(curl -s -m 10 -o /tmp/.patrol_health -w '%{http_code}' "$SITE/api/v1/health?deep=1" 2>/dev/null || echo 000)
if [ "$HC" = "200" ] && grep -q '"db":"ok"' /tmp/.patrol_health 2>/dev/null; then
  patrol_line OK "app [OK] health=200 db=ok"
else
  patrol_line WARN "app [WARN] health=${HC:-000} body=$(head -c 120 /tmp/.patrol_health 2>/dev/null)"
fi
rm -f /tmp/.patrol_health

COVER_KEY=$(docker exec yujee-postgres-1 psql -U yujee -d yujee -tAc \
  "select cover_thumbnail_r2_key from albums where cover_thumbnail_r2_key is not null order by updated_at desc limit 1" 2>/dev/null | tr -d '\r' | head -1)
if [ -n "${COVER_KEY:-}" ]; then
  ASSET="$SITE/api/v1/assets/$COVER_KEY"
  SC=$(curl -s -m 15 -o /dev/null -w '%{http_code}' "$ASSET" 2>/dev/null || echo 000)
  LC=$(curl -s -L -m 30 -o /dev/null -w '%{http_code} %{content_type}' "$ASSET" 2>/dev/null || echo "000 -")
  case "$LC" in
    "200 image/"*) patrol_line OK "assets [OK] redirect=$SC final=${LC}" ;;
    *)             patrol_line WARN "assets [WARN] cover redirect=$SC final=${LC} key=$COVER_KEY" ;;
  esac
else
  patrol_line WARN "assets [WARN] 库里取不到 cover_thumbnail_r2_key,资源链路未探"
fi

# ── 6. 告警汇总:本轮有 WARN 才发一条飞书;无 WARN 不打扰 ──────
if [ "${#WARN_LINES[@]}" -gt 0 ]; then
  body="共 ${#WARN_LINES[@]} 条 WARN:"
  for i in "${!WARN_LINES[@]}"; do
    body="${body}\n$((i+1)). ${WARN_LINES[$i]}"
  done
  alert "$body"
fi

# 显式 0 退出:与历史语义一致(最后一行 echo 即 0),告警/curl 任何失败都不透传。
exit 0
