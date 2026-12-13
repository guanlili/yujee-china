#!/usr/bin/env node
// Resend 通道体检:验证域名状态 + 发一封测试信。
//
// 用法(在 Mac 或服务器上):
//   RESEND_API_KEY=re_xxx AUTH_EMAIL_FROM='Yujee <noreply@yujeeai.com>' \
//     node scripts/check-resend.mjs you@example.com
//
// 只读 + 一封测试信,不改任何配置。失败码:
//   401 API key 无效 / 403 发件域未验证(去 Resend 看 Domains) / 422 参数或收件人被拒。
const key = process.env.RESEND_API_KEY;
const from = process.env.AUTH_EMAIL_FROM || 'Yujee <noreply@yujeeai.com>';
const to = process.argv[2];

if (!key) {
  console.error('缺少 RESEND_API_KEY');
  process.exit(2);
}
if (!to) {
  console.error('用法: node scripts/check-resend.mjs <收件邮箱>');
  process.exit(2);
}

const api = (path, init) =>
  fetch(`https://api.resend.com${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    signal: AbortSignal.timeout(15_000),
  });

const domains = await api('/domains');
if (!domains.ok) {
  console.error(`域名查询失败: ${domains.status} ${await domains.text()}`);
  process.exit(1);
}
const list = (await domains.json())?.data ?? [];
const domain = from.match(/@([^>\s]+)/)?.[1] ?? '(未知)';
const hit = list.find((d) => d.name === domain);
if (!list.length) {
  console.error('账号下还没有域名。先在 Resend → Domains 添加并验证发件域。');
  process.exit(1);
}
console.log('域名:');
for (const d of list) console.log(`  ${d.name}  status=${d.status}  region=${d.region ?? '-'}`);
if (!hit) console.error(`⚠️ 发件域 ${domain} 不在列表里,发信会被 403`);
else if (hit.status !== 'verified') console.error(`⚠️ ${domain} 状态是 ${hit.status},还没验证通过`);

const res = await api('/emails', {
  method: 'POST',
  body: JSON.stringify({
    from,
    to,
    subject: '遇见 · 邮件通道自检',
    text: '如果你看到这封信,说明 Resend 通道已打通:域名验证通过、API key 有效、收件可达。',
    html: '<p>如果你看到这封信,说明 <b>Resend</b> 通道已打通:域名验证通过、API key 有效、收件可达。</p>',
  }),
});
const body = await res.text();
if (!res.ok) {
  console.error(`发信失败: ${res.status} ${body}`);
  process.exit(1);
}
console.log(`已提交发送: ${body}`);
