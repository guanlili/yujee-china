import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NextRequest } from 'next/server';

import * as middleware from './middleware';

const { getAuthRedirect, isProtectedPath } = middleware;

describe('middleware routing decisions', () => {
  it('protects localized tool and dashboard routes', () => {
    assert.equal(isProtectedPath('/album/demo'), true);
    assert.equal(isProtectedPath('/my-albums'), true);
    assert.equal(isProtectedPath('/credits'), true);
    assert.equal(isProtectedPath('/login'), false);
  });

  it('redirects anonymous protected requests to the locale login page', () => {
    assert.deepEqual(getAuthRedirect('/zh/my-albums', false), {
      pathname: '/zh/login',
      from: '/zh/my-albums',
    });
  });

  it('does not redirect removed legacy routes', () => {
    assert.equal(getAuthRedirect('/text-to-video', false), null);
    assert.equal(getAuthRedirect('/dashboard', false), null);
    // /create was removed — creation now funnels straight into /album.
    assert.equal(getAuthRedirect('/create', false), null);
    assert.equal(isProtectedPath('/create'), false);
  });

  it('permanently redirects the bare apex to the default locale', () => {
    // Must be a 308, not next-intl's 307 — Bing keeps a temporarily-redirected
    // URL in its index, which made / and the default locale duplicate
    // title/description pairs.
    assert.equal(middleware.getRootRedirect('/'), '/zh');
    assert.equal(middleware.getRootRedirect('/en'), null);
    assert.equal(middleware.getRootRedirect('/zh'), null);
    assert.equal(middleware.getRootRedirect('/about'), null);
  });

  it('redirects the removed /create route to the live homepage composer', () => {
    assert.equal(typeof middleware.getLegacyRedirect, 'function');
    assert.deepEqual(middleware.getLegacyRedirect('/create'), {
      pathname: '/zh',
      hash: '#homepage-composer',
    });
    assert.deepEqual(middleware.getLegacyRedirect('/zh/create'), {
      pathname: '/zh',
      hash: '#homepage-composer',
    });
  });

  // next-intl ships `alternateLinks: true` by default, which makes the
  // middleware attach an hreflang Link: header enumerating routing.locales — it
  // is path-agnostic and cannot know that a guide exists in English only.
  //
  // Google treats the Link: header, the <head> tags and the sitemap as three
  // interchangeable ways of saying the same thing. Leaving the header on meant
  // one response asserted five languages in its header and one in its head, and
  // the header's x-default pointed at an unprefixed URL that is in neither
  // sitemap nor head. An hreflang cluster Google cannot reconcile gets
  // discounted site-wide, so this took the landing page down with it.
  //
  // Every indexable page emits real <link rel="alternate"> tags through
  // publicPageMetadata → localeAlternates, which narrows correctly. The header
  // was redundant even where it was accidentally true.
  it('never attaches an hreflang Link header — the head tags are the only cluster', async () => {
    for (const path of [
      '/en/guides/turn-old-family-photos-into-a-book',
      '/en',
      '/zh/examples',
    ]) {
      const response = await middleware.default(
        new NextRequest(new URL(path, 'https://yujeeai.com')),
      );
      const link = response.headers.get('link') ?? '';
      assert.ok(
        !link.includes('hreflang'),
        `${path} still advertises hreflang in a Link header: ${link}`,
      );
    }
  });
});

// 2026-12-03:限流代码从 2026-10-30 起就没跑过 —— config.matcher 把 /api 排除在外,
// middleware 对 API 请求根本不执行。生产实测连打 140 次 /api/v1/health 全是 200。
// 这里锁两件事:①matcher 必须包含 API;②规则本身按「最具体前缀优先」命中。
describe('API rate limiting', () => {
  const { checkRateLimit, matchRateRule, __resetRateLimitStore, config } = middleware;

  it('runs for API paths (matcher must not exclude /api)', () => {
    assert.ok(
      config.matcher.includes('/api/:path*'),
      'matcher 少了 /api/:path*,限流会重新变成死代码',
    );
  });

  it('picks the most specific prefix for OTP sending', () => {
    assert.equal(
      matchRateRule('/api/auth/phone-number/send-otp')?.limit,
      5,
      '发码端点必须命中最紧的规则,而不是落到 /api/ 的 120/min',
    );
    assert.equal(matchRateRule('/api/auth/sign-in/email')?.limit, 10);
    assert.equal(matchRateRule('/api/v1/albums')?.limit, 120);
    // 图片出口必须比普通 API 宽松:一页几十张图会瞬间打满 120。
    assert.equal(matchRateRule('/api/v1/assets/cover-thumbs/a/b.jpg')?.limit, 600);
    assert.equal(matchRateRule('/zh/album'), null);
  });

  it('allows session reads well past the OTP budget', () => {
    __resetRateLimitStore();
    for (let i = 0; i < 100; i += 1) {
      assert.equal(checkRateLimit('/api/auth/get-session', '10.0.0.1'), true);
    }
  });

  it('blocks the sixth OTP send in a minute', () => {
    __resetRateLimitStore();
    for (let i = 0; i < 5; i += 1) {
      assert.equal(checkRateLimit('/api/auth/phone-number/send-otp', '10.0.0.2'), true);
    }
    assert.equal(checkRateLimit('/api/auth/phone-number/send-otp', '10.0.0.2'), false);
    // 换来源仍然是独立的桶。
    assert.equal(checkRateLimit('/api/auth/phone-number/send-otp', '10.0.0.3'), true);
  });
});
