import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTransientDbError, withDbRetry } from './transient';
import { setLoggerSinkForTest } from '@/lib/log/logger';

// 2026-12-03 生产巡检:48 小时内 20 次 "Failed query",PG 侧零 ERROR,说明是客户端
// 建连/连接中断,而 postgres.js 不会重发失败的 query。这里锁住"只重试连接层错误、
// 不重试 SQL 语义错误"这条边界,免得以后有人顺手把超时/约束冲突也塞进来。

setLoggerSinkForTest(() => {}); // 重试日志不进 CI 输出

function withCode(code: string, message = 'boom'): Error {
  return Object.assign(new Error(message), { code });
}

test('isTransientDbError: socket 与 postgres.js 连接类错误算偶发', () => {
  for (const code of ['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN']) {
    assert.equal(isTransientDbError(withCode(code)), true, code);
  }
  for (const code of ['CONNECTION_CLOSED', 'CONNECT_TIMEOUT', 'CONNECTION_ENDED']) {
    assert.equal(isTransientDbError(withCode(code)), true, code);
  }
});

test('isTransientDbError: PG 的"暂时不可用"SQLSTATE 算偶发', () => {
  assert.equal(isTransientDbError(withCode('57P01')), true);
  assert.equal(isTransientDbError(withCode('57P03')), true);
});

test('isTransientDbError: SQL 语义错误不算偶发', () => {
  // 唯一约束冲突、语句超时、语法错、BEGIN 已开事务 —— 重试只会把错误放大
  for (const code of ['23505', '57014', '42601', '25001']) {
    assert.equal(isTransientDbError(withCode(code)), false, code);
  }
  assert.equal(isTransientDbError(new Error('plain')), false);
  assert.equal(isTransientDbError(undefined), false);
  assert.equal(isTransientDbError('ECONNRESET'), false);
});

test('isTransientDbError: drizzle 把真正原因挂在 cause 上也能识别', () => {
  const wrapped = Object.assign(new Error('Failed query: select 1'), {
    cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }),
  });
  assert.equal(isTransientDbError(wrapped), true);

  const twoLevel = Object.assign(new Error('Failed query'), {
    cause: Object.assign(new Error('nested'), {
      cause: Object.assign(new Error('write ECONNREFUSED'), { code: 'ECONNREFUSED' }),
    }),
  });
  assert.equal(isTransientDbError(twoLevel), true);

  const semantic = Object.assign(new Error('Failed query'), {
    cause: Object.assign(new Error('duplicate key'), { code: '23505' }),
  });
  assert.equal(isTransientDbError(semantic), false);
});

test('withDbRetry: 偶发错误重试一次后成功,且只调用两次', async () => {
  let calls = 0;
  const result = await withDbRetry(async () => {
    calls += 1;
    if (calls === 1) throw withCode('ECONNRESET');
    return 'ok';
  });
  assert.equal(result, 'ok');
  assert.equal(calls, 2);
});

test('withDbRetry: 语义错误立刻抛,不重试', async () => {
  let calls = 0;
  await assert.rejects(
    withDbRetry(async () => {
      calls += 1;
      throw withCode('23505', 'duplicate key');
    }),
    /duplicate key/,
  );
  assert.equal(calls, 1);
});

test('withDbRetry: 连续偶发失败最终抛出最后一次错误', async () => {
  let calls = 0;
  await assert.rejects(
    withDbRetry(async () => {
      calls += 1;
      throw withCode('CONNECTION_CLOSED', `attempt ${calls}`);
    }),
    /attempt 2/,
  );
  assert.equal(calls, 2);
});
