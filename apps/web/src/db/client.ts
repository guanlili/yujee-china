import { drizzle, type PostgresJsQueryResultHKT } from 'drizzle-orm/postgres-js';
import type { ExtractTablesWithRelations } from 'drizzle-orm';
import type { PgTransaction } from 'drizzle-orm/pg-core';
import postgres from 'postgres';
import { env } from '@/lib/env';
import * as schema from './schema';

// DATABASE_SSL 显式给定则完全覆盖启发式 —— 单机 compose 的 PG 挂自签证书、或
// 可信内网只想明文,都靠它显式表态;未设时维持旧行为:localhost/127.0.0.1 免
// TLS,其余一律 require(只加密不验链,自签证书可用;要验链用 verify-full)。
export function resolveDatabaseSsl(
  url: string,
  mode: 'disable' | 'prefer' | 'require' | 'verify-full' | undefined,
): 'prefer' | 'require' | 'verify-full' | boolean | undefined {
  if (mode === 'disable') return false;
  if (mode) return mode;
  return /localhost|127\.0\.0\.1/.test(url) ? undefined : 'require';
}

// 生产环境把空闲连接留久一点(5 分钟):这个站点约 0.4 请求/分钟,原来 20 秒回收
// 等于几乎每个请求都要新建 TCP+TLS,任何一次建连抖动都直接落到用户身上
// (2026-12-03 巡检:48 小时 20 次 Failed query,PG 侧零 ERROR,全是客户端建连/中断)。
// max 10 的上限不变,PG 侧 max_connections=100,余量充足。
//
// dev / 测试保持 20 秒:postgres.js 的 idleTimer 和 socket 都不 unref,连接池会把
// node 的事件循环拖住,300 秒的池会让每个测试进程跑完用例后再挂 5 分钟才退出
// (2026-12-03 实测:web tests 从 4.6 min 变成挂死)。
const IS_PROD = process.env.NODE_ENV === 'production';
const IDLE_TIMEOUT_SECONDS = IS_PROD ? 300 : 20;

const client = postgres(env.DATABASE_URL, {
  max: 10,
  idle_timeout: IDLE_TIMEOUT_SECONDS,
  max_lifetime: 60 * 30,
  connect_timeout: 10,
  // 让内核定期探活,避免长时间空闲的连接被中间层(云厂商 NAT/安全组)静默掐掉后
  // 第一次写入才发现断了。只在生产开:测试里不需要,也不想再多一个 setTimeout。
  ...(IS_PROD ? { keep_alive: 60 } : {}),
  ssl: resolveDatabaseSsl(env.DATABASE_URL, env.DATABASE_SSL),
  prepare: false,
});

export const db = drizzle(client, { schema });
export type DB = typeof db;

// The handle passed to db.transaction(async (tx) => ...).
export type Tx = PgTransaction<
  PostgresJsQueryResultHKT,
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;

// Accept either the top-level db or an open transaction. Repos use this
// so callers can compose multi-table writes atomically (invariant 8).
export type DbOrTx = DB | Tx;
