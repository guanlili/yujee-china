import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, '../../../../../../');
const webSrcRoot = path.join(repoRoot, 'apps/web/src');

function toRepoPath(file: string): string {
  return path.relative(repoRoot, file).split(path.sep).join('/');
}

function listFiles(root: string): string[] {
  const entries = readdirSync(root, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      files.push(...listFiles(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }

  return files;
}

function listSourceFiles(): string[] {
  return listFiles(webSrcRoot)
    .filter((file) => /\.(ts|tsx)$/.test(file))
    .filter((file) => !file.endsWith('v3-teardown-guard.test.ts'));
}

test('web no longer exposes browser-facing v2 api routes or v2 album calls', () => {
  assert.equal(existsSync(path.join(repoRoot, 'apps/web/src/app/api/' + 'v2')), false);

  const forbidden = ['/api/' + 'v2', '/' + 'v2' + '/album'];
  const offenders = listFiles(path.join(repoRoot, 'apps/web/src'))
    .filter((file) => !file.endsWith('v3-teardown-guard.test.ts'))
    .filter((file) => /\.(ts|tsx)$/.test(file))
    .filter((file) => {
      const text = readFileSync(file, 'utf8');
      return forbidden.some((token) => text.includes(token));
    })
    .map((file) => path.relative(repoRoot, file));

  assert.deepEqual(offenders, []);
});

test('contracts no longer exposes the old v2 contract module', () => {
  assert.equal(existsSync(path.join(repoRoot, 'packages/contracts/src/' + 'v2.ts')), false);

  const indexText = readFileSync(path.join(repoRoot, 'packages/contracts/src/index.ts'), 'utf8');
  assert.equal(indexText.includes("./" + "v2"), false);

  const packageJson = JSON.parse(
    readFileSync(path.join(repoRoot, 'packages/contracts/package.json'), 'utf8'),
  ) as { exports?: Record<string, string> };
  assert.equal(Object.hasOwn(packageJson.exports ?? {}, './' + 'v2'), false);
});

test('web keeps the v1 infrastructure route whitelist used by V3', () => {
  const allowedRoutes = [
    'apps/web/src/app/api/v1/admin/cleanup-anon/route.ts',
    'apps/web/src/app/api/v1/admin/cleanup-photos/route.ts',
    'apps/web/src/app/api/v1/admin/create-user/route.ts',
    'apps/web/src/app/api/v1/admin/grant-credit/route.ts',
    'apps/web/src/app/api/v1/admin/invite-codes/route.ts',
    // 模型配置管理(2026-10-30,管理后台「模型设置」页)
    'apps/web/src/app/api/v1/admin/model-config/route.ts',
    'apps/web/src/app/api/v1/admin/changelog/route.ts',
    'apps/web/src/app/api/v1/admin/changelog/[id]/route.ts',
    'apps/web/src/app/api/v1/admin/model-options/route.ts',
    // 更新日志(2026-10-30)
    'apps/web/src/app/api/v1/changelog/route.ts',
    'apps/web/src/app/api/v1/changelog/unread-count/route.ts',
    'apps/web/src/app/api/v1/changelog/mark-seen/route.ts',
    'apps/web/src/app/api/v1/admin/recover-stuck/route.ts',
    // draft_pages 行修复(2026-08-03 一次性维护接口,幂等;生产 DATABASE_URL 是
    // sensitive env 本地拉不出,只能由生产运行时自己执行)
    'apps/web/src/app/api/v1/admin/repair-draft-pages/route.ts',
    // mag-09 老书页面修复(2026-08-23 一次性维护接口,默认 dry-run,幂等)
    'apps/web/src/app/api/v1/admin/repair-mag09-pages/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/chapters/route.ts',
    // AI 生图(2026-08-18,docs/specs/2026-08-18-ai-image-generation-design.md)。
    // 放 v1 与 photo-originals 同族:产出就是一张普通照片,走同一套 photoId / R2 /
    // album_photos 台账,下游导出分享备份因此零改动。
    'apps/web/src/app/api/v1/albums/[uuid]/generate-image/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/cover-thumbnail-upload-url/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/cover-thumbnail/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/share/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/messages/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/pages/[idx]/route.ts',
    // 整页交换的原子重排(2026-08-01,docs/specs/2026-08-01-swap-gesture-and-page-swap-design.md)
    'apps/web/src/app/api/v1/albums/[uuid]/pages/reorder/route.ts',
    // 抠图 mask 的签名 GET(2026-09-09 照片视觉档案那批):渲染优先用服务端 isnet
    // 的分割结果,与 photo-originals 同族(同一套 photoId / R2 / album_photos 台账)。
    'apps/web/src/app/api/v1/albums/[uuid]/photo-masks/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/photo-masks/urls/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/photo-originals/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/photo-originals/upload-url/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/photo-originals/urls/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/photo-snapshot-upload-url/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/photo-snapshot/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/pdf-upload-url/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/pdf/route.ts',
    // 纪念票根(2026-12-30):相册照片生成演唱会票/拍立得纪念卡,PNG 浏览器渲染后
    // 预签名直传 R2,与 pdf-upload-url 同族(同一套 R2 / 相册权限)。
    'apps/web/src/app/api/v1/albums/[uuid]/tickets/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/tickets/upload-url/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/route.ts',
    'apps/web/src/app/api/v1/albums/route.ts',
    // 资源出口代理(私有桶 → 302 预签名):图片/PDF 全靠它,属基础设施路由
    'apps/web/src/app/api/v1/assets/[...key]/route.ts',
    // 协同编辑邀请(2026-08-27):
    // edit-link 创建/旋转(owner),token redeem(真实账号),draft-changes 增量轮询。
    // 成员授权与页面 OCC 都复用 v1/v3 现有路由,不另起 v4。
    'apps/web/src/app/api/v1/albums/[uuid]/edit-link/route.ts',
    'apps/web/src/app/api/v1/edit-links/[token]/redeem/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/draft-changes/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/members/route.ts',
    'apps/web/src/app/api/v1/albums/[uuid]/members/[userId]/route.ts',
    'apps/web/src/app/api/v1/billing/checkout/route.ts',
    // 购买入口可用性(2026-11-17):只回一个布尔,匿名可读 —— 首页/定价区在未登录时
    // 也要能判定「现在能不能买」。不返回 provider 名、不返回缺哪把钥匙。
    'apps/web/src/app/api/v1/billing/checkout-availability/route.ts',
    'apps/web/src/app/api/v1/credit/balance/route.ts',
    'apps/web/src/app/api/v1/feedback/route.ts',
    'apps/web/src/app/api/v1/credit/history/route.ts',
    'apps/web/src/app/api/v1/invite/redeem/route.ts',
    'apps/web/src/app/api/v1/fonts/subset/route.ts',
    'apps/web/src/app/api/v1/health/route.ts',
    // 埋点与前端错误上报(2026-11-10):匿名也可写,只收白名单事件名与脱敏 meta
    'apps/web/src/app/api/v1/events/route.ts',
    'apps/web/src/app/api/v1/user/billing/route.ts',
    'apps/web/src/app/api/v1/user/me/route.ts',
  ].sort();

  const actualRoutes = listFiles(path.join(repoRoot, 'apps/web/src/app/api/v1'))
    .filter((file) => file.endsWith('/route.ts'))
    .map(toRepoPath)
    .sort();

  assert.deepEqual(actualRoutes, allowedRoutes);
});

test('web no longer calls the retired v1 album chat business endpoint', () => {
  const retiredAlbumChatCall = /\/api\/v1\/albums\/(?:\$\{[^}]+\}|[^'"`])*\/chat\b/;
  const offenders = listSourceFiles()
    .filter((file) => retiredAlbumChatCall.test(readFileSync(file, 'utf8')))
    .map(toRepoPath)
    .sort();

  assert.deepEqual(offenders, []);
});
