#!/usr/bin/env bash
# 封掉 yujee web 8080 的公网直连(2026-12-03)。
#
# 安装: sudo install -m 755 deploy/china/bin/docker-firewall-8080.sh /usr/local/sbin/yujee-docker-firewall.sh
# 开机: crontab -l | grep -q yujee-docker-firewall || (crontab -l; echo '@reboot sleep 20 && sudo /usr/local/sbin/yujee-docker-firewall.sh') | crontab -
#
# 为什么要这条:compose 里 web 发布的是 0.0.0.0:8080(IP 阶段留下的入口)。Docker
# 发布端口绕过 ufw —— ufw 只管 INPUT,发布端口走 DNAT → FORWARD,于是
# http://<公网IP>:8080 一直能裸访问应用:无 TLS、不进 nginx 访问日志、绕开
# nginx 的体积/超时限制,也绕开按真实 IP 分桶的限流(没有 XFF 就全落 'unknown')。
#
# 两个必须的细节:
#   1) 不能用 `--dport 8080` —— 到这一跳端口已被 DNAT 成容器内的 3000,永不命中;
#      要用 conntrack 的「原始目的端口」。
#   2) 必须先放行 ESTABLISHED,RELATED —— 回程包在 conntrack 里原始目的端口仍是
#      8080,否则 SYN-ACK 也被丢,nginx 侧表现为 504(2026-12-03 现场踩过)。
set -u

add() {
  if ! iptables -C DOCKER-USER "$@" 2>/dev/null; then
    iptables -I DOCKER-USER 1 "$@"
  fi
}

# 顺序敏感(后插入的排最前),所以倒着插:
add -p tcp -m conntrack --ctorigdstport 8080 -j DROP
add -s 172.18.0.0/16 -p tcp -m conntrack --ctorigdstport 8080 -j RETURN   # speakup_default:nginx
add -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
