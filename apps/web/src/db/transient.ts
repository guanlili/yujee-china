import { logger } from '@/lib/log/logger';

// 连接级偶发错误的一次性重试。
//
// 为什么要有这个文件(2026-12-03 生产巡检):
// 48 小时里 web 容器记了 20 条 `unhandled exception / Failed query`,分布在
// events 埋点写入和三个每小时跑的 admin 清理任务(cleanup-anon /
// cleanup-photos / recover-stuck)上,而 PG 容器这段时间一条 ERROR 都没有 ——
// 说明查询根本没送到数据库,是客户端建连或连接中断。
//
// postgres.js 的行为: socket 出错时只 reject 当前 query,连接自己重连,但**不会**
// 重发那条 query(connection.js 的 error() → queryError())。所以一次几百毫秒的
// 网络抖动 = 调用方直接看到 500。埋点接口的注释里写着"永不因为埋点报错影响
// 调用方",但一次 DB 抖动就把它变成了 500,这是实现与约定不一致。
//
// 这里只重试"连接建立/中断"这一类错误,不碰 SQL 语义错误(约束冲突、语句超时、
// 语法错、BEGIN 已在事务里等)。因此只允许用在幂等或重复无害的调用点上:
// 埋点插入(多写一条落地页浏览无副作用)、清理任务(按条件重复删/改同样收敛)。

const TRANSIENT_CODES = new Set([
  // Node socket 层
  'ECONNREFUSED',
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  // postgres.js 自造
  'CONNECT_TIMEOUT',
  'CONNECTION_CLOSED',
  'CONNECTION_ENDED',
  'CONNECTION_DESTROYED',
  'CONNECTION_TIMEOUT',
  // PostgreSQL 服务端"暂时不可用"类 SQLSTATE
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
]);

function errorFields(e: unknown): { code?: string; name?: string; message?: string } {
  if (!e || typeof e !== 'object') return {};
  const x = e as { code?: unknown; name?: unknown; message?: unknown };
  return {
    code: typeof x.code === 'string' ? x.code : undefined,
    name: typeof x.name === 'string' ? x.name : undefined,
    message: typeof x.message === 'string' ? x.message : undefined,
  };
}

/**
 * 判断一个错误是不是"连接层偶发故障"。
 *
 * drizzle 会把自己的 `DrizzleQueryError` 抛出来,真正的 PG/socket 错误挂在
 * `cause` 上,所以这里顺着 cause 链走(最多 3 层),任一层命中即算。
 */
export function isTransientDbError(e: unknown, depth = 0): boolean {
  if (!e || typeof e !== 'object' || depth > 3) return false;
  const { code } = errorFields(e);
  if (code && TRANSIENT_CODES.has(code)) return true;
  return isTransientDbError((e as { cause?: unknown }).cause, depth + 1);
}

function describe(e: unknown): string {
  const { code, name, message } = errorFields(e);
  const head = [name, code].filter(Boolean).join('/');
  return `${head || 'error'}: ${(message ?? String(e)).slice(0, 160)}`;
}

/**
 * 执行一次 DB 操作,连接层偶发错误时重试一次(默认共 2 次尝试)。
 *
 * 重试前等一小段(150ms ± jitter):postgres.js 收到 socket 错误后正在重建连接,
 * 立刻重试大概率还落在"没有可用连接"的窗口里。
 */
export async function withDbRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastError = e;
      const isLast = i === attempts - 1;
      if (isLast || !isTransientDbError(e)) throw e;
      const delay = 150 + Math.floor(Math.random() * 100);
      logger.warn(
        { attempt: i + 1, attempts, delayMs: delay, err: describe(e) },
        'db.transient.retry',
      );
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}
