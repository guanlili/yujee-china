import { ZodError } from 'zod';
import * as Sentry from '@sentry/nextjs';
import { AppError } from './error-codes';
import { err } from './err';
import { logger } from '@/lib/log/logger';

type ErrorLike = Error & {
  code?: string;
  detail?: string;
  hint?: string;
  constraint?: string;
  severity?: string;
  cause?: unknown;
};

function errorFields(e: Error): Record<string, string> {
  const x = e as ErrorLike;
  const out: Record<string, string> = {};
  if (typeof x.code === 'string') out.code = x.code;
  if (typeof x.detail === 'string') out.detail = x.detail;
  if (typeof x.hint === 'string') out.hint = x.hint;
  if (typeof x.constraint === 'string') out.constraint = x.constraint;
  if (typeof x.severity === 'string') out.severity = x.severity;
  return out;
}

/**
 * 把异常整理成能排障的结构。
 *
 * 旧实现只打 `{ message, stack }`,而 drizzle 把真正的数据库错误包在 `cause` 上
 * (`DrizzleQueryError` -> `PostgresError`/socket Error)。结果是 2026-11-25~12-03 生产的
 * 20 条 `Failed query` 只知道"查询失败了",不知道是约束冲突、语句超时还是连接断了,
 * 白丢了一周现场。这里顺着 cause 链把 code/detail/constraint 一起打出来。
 */
function describe(e: unknown): Record<string, unknown> {
  if (!(e instanceof Error)) return { err: e };
  const out: Record<string, unknown> = {
    name: e.name,
    message: e.message,
    stack: e.stack,
    ...errorFields(e),
  };

  const chain: Record<string, unknown>[] = [];
  let cause = (e as ErrorLike).cause;
  for (let depth = 0; cause && depth < 3; depth++) {
    if (!(cause instanceof Error)) {
      chain.push({ value: String(cause).slice(0, 300) });
      break;
    }
    chain.push({ name: cause.name, message: cause.message, ...errorFields(cause) });
    cause = (cause as ErrorLike).cause;
  }
  if (chain.length > 0) out.cause = chain;
  return out;
}

export function fromException(e: unknown): Response {
  if (e instanceof AppError) {
    return err(e.code, e.message, e.status, e.details);
  }
  if (e instanceof ZodError) {
    return err('VALIDATION_FAILED', e.issues.map((i) => i.message).join('; '), 400);
  }
  logger.error({ err: describe(e) }, 'unhandled exception');
  // 走到这里就是要给用户回 500 的路径,也是唯一需要人看的事件。之前只打日志不上报,
  // GlitchTip 里因此看不到任何 5xx(2026-12-03 巡检发现的盲区):路由自己在 catch 里
  // 把异常转成了 500 响应,没有 throw,Next 的 onRequestError 抓不到。
  // DSN 没配时 captureException 是空操作,本地/CI 无副作用。
  Sentry.captureException(e);
  return err('INTERNAL_ERROR', 'Internal server error', 500);
}
