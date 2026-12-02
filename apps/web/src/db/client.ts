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

const client = postgres(env.DATABASE_URL, {
  max: 10,
  // 20 秒就回收空闲连接,对这个站点的流量(约 0.4 请求/分钟)来说等于几乎每个请求
  // 都要新建 TCP+TLS 连接,任何一次建连抖动都直接落到用户身上(2026-12-03 巡检:
  // 48 小时内 20 次 Failed query,PG 侧零 ERROR,全是客户端建连/中断)。
  // 放宽到 5 分钟,平时留 1~2 条热连接,建连频率降一个量级;max 10 的上限不变,
  // PG 侧 max_connections=100,余量充足。
  idle_timeout: 300,
  max_lifetime: 60 * 30,
  connect_timeout: 10,
  // 让内核定期探活,避免长时间空闲的连接被中间层(云厂商 NAT/安全组)静默掐掉后
  // 第一次写入才发现断了。
  keep_alive: 60,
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
