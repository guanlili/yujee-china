import { sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { ok } from '@/lib/api/ok';
import { err } from '@/lib/api/err';
import { logger } from '@/lib/log/logger';

// 健康检查。默认只回进程存活(便宜、无依赖,容器探活可以高频打)。
//
// deep=1 时额外探一次数据库(select 1)。为什么需要(2026-12-03 事故):
// 11-24 给 web 加 GlitchTip 外部网络后,`postgres` 这个主机名在容器里被解析到了
// GlitchTip 的库(同一网络下重名),web 从此一条 SQL 都没成功过。但首页是 ISR、
// /api/v1/health 又不碰库,于是连续 8 天所有监控全绿,只有埋点写入静默失败。
// 冒烟和部署巡逻改用 deep,就是为了让「进程活着但库连不上」当场变红。
export async function GET(req: Request) {
  const deep = new URL(req.url).searchParams.get('deep') === '1';
  const time = new Date().toISOString();

  if (!deep) return ok({ ok: true, time });

  try {
    await db.execute(sql`select 1`);
    return ok({ ok: true, time, db: 'ok' });
  } catch (e) {
    // 不把连接串/主机名回给调用方,完整原因只进日志。
    logger.error({ err: e instanceof Error ? e.message : e }, 'health.db.fail');
    return err('DB_UNAVAILABLE', 'database unreachable', 503);
  }
}
