# Yujee Web

Next.js app for the product UI, auth, billing, album state, V3 orchestration, and browser-owned export flow.

## Responsibilities

- **购买入口的可用性判定**:`isCheckoutConfigured()`(`lib/billing/checkout-availability.ts`)按当前
  `ACTIVE_CHECKOUT_PROVIDER` 查对应凭据;首页在服务端直接算,`/[locale]/credits` 与相册购买弹窗
  是客户端组件、拿不到 env,统一走 `GET /api/v1/billing/checkout-availability`(只返回一个布尔,
  不暴露 provider 名与密钥)经 `useCheckoutAvailability()` 读取。不可用时按钮禁用、文案换
  「暂不可购买」—— 点下去才 503 等于给用户一个坏按钮。
- User-facing pages and editor shell.
- Auth through `better-auth`.
- Billing/credits through 支付宝电脑网站支付(手写 RSA2 签名,不引 SDK;
  `POST /api/v1/billing/checkout` 统一发起,异步通知落 `POST /api/webhooks/alipay`)
  and the credit ledger. 海外卡通道(Waffo / Creem)已于 2026-11-17 整体删除 ——
  两者从未在生产跑起来过,相关代码与 env 一并移除,将来接海外卡按新通道重做。
- 游客模式(匿名影子账号,anonymous 插件):落地页点「发送」即静默建号,免登录走完
  建相册 → CLIP 分组 → 讲故事 → 选版 → 确认封面(**占位成稿**:内页保留模板 sample,
  封面/封尾也全量落模板 sample(含非标题槽)—— 占位书本来就明示是「示例」,不存在印
  模板作者年份地名的顾虑,靠它撑住游客的第一印象;真成稿路径只兜标题槽不变,
  见 `design-apply.ts` 的 `coverTextBase`/`placeholderCoverTextBase`),
  `albums.copy_source='placeholder'`,零 AI/零积分/零 R2)→ 本地导出。只有三件事要
  真实账号:对话改书(design-chat)、保存(照片快照)、分享 —— API 层 `requireRealUser`
  403 `ANON_UPGRADE_REQUIRED`,前端统一弹登录。登录时过户相册并删匿名号 —— 邮箱验证/
  OAuth 走 `onLinkAccount` 与 `linkAnonymousOnVerifyEmail` 兜底;手机号注册/密码登录/
  验证码登录(`/phone-signup`、`/sign-in/phone-number`、`/phone-number/verify`)走显式
  after-hook(插件默认 matcher 的前缀名单一个都不含;user 级 after 先跑,
  `onLinkAccount` 里的按主键实查闸把插件 hook 的二次触发拦成 no-op)。手机号体系
  2026-10-28 起为短信 OTP 真实验证版:注册强制验码(`/phone-signup/send-otp` 发码,
  `consumePhoneNumberOTP` 验码消费,建号即 `phoneNumberVerified=true`);登录页手机
  模式有「密码 | 验证码」子模式(验证码走插件 `/phone-number/send-otp` +
  `/phone-number/verify`,未注册号发码静默 200 不烧钱、验码回 OTP_NOT_FOUND 由前端
  引导注册;`requireVerification` 保持全局关,存量号首次验码登录自动转正);找回密码
  走插件 `POST /phone-number/request-password-reset` 与 `POST /phone-number/reset-password`。
  验证码真实下发集中在 `lib/sms/`(`SMS_DELIVERY=capture|aliyun` 开关,镜像
  `EMAIL_DELIVERY`:capture 写 `EMAIL_CAPTURE_FILE`,kind `phone-otp`/`phone-otp-reset`
  按 scene 分;aliyun 走阿里云 SDK,错误码翻译见 `aliyun-sms.ts`,频控类回 429)。
  限流四层:同号 60s 一条(before-hook/端点内查 `verifications` 最新行,登录与注册
  发码共享窗口)+ 同 IP(发码 3 次/分钟、找回 3 次/小时、注册 5 次/10 分钟)+
  插件兜底 10 次/分钟 + 阿里云控制台流控。手机号归一收紧为大陆 11 位裸号
  (`1[3-9]` 开头,剥 `+86`;存量混格式由迁移 0034 收敛)。忘记密码页默认手机号,
  `?mode=email` 仍走邮件链接。
  前端检测 `copySource='placeholder'`
  自动重发 POST /design 补跑真 compose(此时才
  precheck+hold 计费)。游客硬上限:20 张/本、1 本/号、匿名注册每 IP 每小时 5 次
  (`src/config/anon.ts`)。清理只扫**一本书都没做**的空游客(超 7 天未转正,cron
  `/api/v1/admin/cleanup-anon`);**做过书的游客永久保留** —— 他传过照片、等过生成、
  翻过成品,是转化漏斗上最强的意向信号,删掉等于连召回话术一起扔了。后台用户列表
  因此有三态视图(正式用户 / 全部 / 做了书没注册),相册数可点进只读预览
  (`/{locale}/admin/albums/[uuid]`,`adminService.previewAlbum`,照片走 photo-originals
  私有桶预签名,不依赖用户主动保存的分享快照)。
- Album/job persistence in Postgres via Drizzle.
- 第三方登录(都是 env 门控,配了才显示):Apple(`APPLE_*` 四件套,client secret 从
  .p8 动态签发,`lib/auth/apple-client-secret.ts`);观猹统一登录(watcha.cn
  OAuth2.0 生态登录,2026-11 骨架就位:`WATCHA_OAUTH_*` 五件套配齐才挂载,
  genericOAuth 插件把它注册成一等 social provider —— 走标准 `signIn.social` +
  `/api/auth/callback/watcha`,回调需在观猹侧注册;观猹技术文档不公开(商务通道
  support@watcha.cn),userinfo 字段名未知,`lib/auth/watcha-oauth.ts` 做矩阵式
  宽容映射 + 无邮箱时 `watcha_{id}@watcha.yujee.local` 占位;拿到资料填 env 即
  启用)。两者的游客并号都由 anonymous 插件 `onLinkAccount` 自动覆盖(`/callback`
  在其 matcher 名单内),无需显式 after-hook。
- Album-level default and per-photo override filter persistence in `albums.photo_filter`.
- Browser -> Web -> Agent orchestration for V3 generation.
- Callback handling from Agent.
- R2 presigned URLs for PDF, thumbnails, and immutable versioned display-photo snapshots. 国内部署可设 `S3_ENDPOINT`/`S3_REGION`/`S3_FORCE_PATH_STYLE` 把同一门面切到任意 S3 兼容存储(腾讯 COS/MinIO;凭证复用 `R2_ACCESS_KEY_ID`/`R2_SECRET_ACCESS_KEY`,region 自动从 COS 域名推导;不设则完全走 R2)。

Web 调**两个**后端服务,别混:

| | 生成 Agent | 设计 Agent |
|---|---|---|
| 客户端 | `src/lib/agent/agent-client.ts` | `src/lib/agent/design-agent-client.ts` |
| 环境变量 | `AGENT_BASE_URL` / `AGENT_SHARED_SECRET` | `DESIGN_AGENT_BASE_URL` / `DESIGN_AGENT_SHARED_SECRET` |
| 响应信封 | `{ok,data}` | 直接 JSON |
| 端点 | `/health`、`/v3/analyze`、`/v3/select-layout`、`/v3/compose` | `/health`、`/api/book`、`/api/chat`、`/api/albums\|traces\|state` |
| Web 侧入口 | `src/app/api/v3/albums/**`(生成编排) | `src/app/api/v3/albums/[uuid]/design-chat/route.ts` |

`agent-client.ts` 只剩三个 submit 方法(`submitAnalyzeV3` / `submitSelectLayoutV3` /
`submitComposeV3`)。旧的 `chapter-chat` / `edit-chat` / `recommend` / `apply-theme` /
`cover` / `finalize` 确实已经没有 Web 路由,残留的只是测试文件与 CSS 里的历史注释 ——
**但"对话改书"这个能力没有消失,它搬到了 design-chat + 设计 Agent 上**,不要因为旧端点
被删就认定该能力不存在。

改动任何调后端的 Web 路由前,先看对应服务的真实 surface:
`engine/src/api/routes.py` 或 `packages/design-agent/src/web/album-server.ts`。

## Directory Map

```text
apps/web/
├── src/app/[locale]/          # Pages, localized routes, album editor entry
├── src/app/api/v1             # Existing product APIs: albums, pdf, credit, user, admin,
│                              #   协同编辑(edit-link/members/draft-changes/edit-links redeem)
├── src/app/api/v3             # Generation/orchestration APIs
├── src/components/album       # Album editor, templates, rendering components
├── src/lib
│   ├── agent                  # Agent HTTP client and contract parsing
│   ├── collaboration          # 协同:能力模型(前后端同一份真相)+ 浏览器端 client
│   ├── generation             # Browser generation client helpers
│   ├── photo                  # Compression, HEIC, clustering, thumbnails, local store
│   ├── pdf                    # Browser/PDF rendering helpers
│   ├── auth / billing / r2    # External service boundaries
│   └── api                    # Error/response helpers
├── src/services               # Business services: album, job, generation, credit, billing
└── src/db                     # Drizzle schema, repos, migrations
```

## Generation Flow

```text
Browser photos(压缩后的轻量图像数据 + EXIF 时间/GPS + 本地聚类标签)
  -> POST /api/v3/albums
  -> generationService.submitAnalyzeV3
  -> Agent /v3/analyze              (纯确定性分组,零 AI 调用)
  <- /api/v3/internal/job-progress callback with V3LayoutTree
                                    (chapter.title 由拍摄时间跨度确定性派生)

story 环节:用户逐章讲故事 -> chapter.chapterContext
  -> POST /api/v3/albums/[uuid]/chapter-context

采访结束 + Browser 200px refs
  -> POST /api/v3/albums/[uuid]/select-layout
  -> Agent /v3/select-layout        (一次确定性选版,零 AI 调用)
  <- completed callback with Page[](texts 先填模板 sample 示例文案,
     所以用户看到的是有字的版面,不是空文字框)

设计卡:用户选封面/封尾组合 + 书页底色(文字三色确定性恒黑,不问模型)
  -> POST /api/v3/albums/[uuid]/design
  -> albumService.applyDesign 建 agent_jobs.kind='compose' 的 job 并**异步派发**
  -> Agent /v3/compose               (202 + callback;全链路唯一的 AI 调用:
     按章并发让 Gemini 看真实照片 + 读用户讲的故事写满全书文案 + 封面/封尾文案 + 字体)
  <- progress 心跳(逐章)…
  <- completed callback: pagesTexts + coverTexts/endingTexts + fonts
     -> jobService.handleV3ComposeCompleted 组页落库 + 推 stage='ready'
```

候选缩略图 / 视觉评委那条链路已整条删除:浏览器不再渲染排版候选缩略图回传给 Agent 评选,
同步的 `/v3/design` 也已被异步 `/v3/compose` 取代。

**加照片后的追加范围成稿**(已设计的书专用):`services/album/append-photos.ts` 增量排版
落地、合并出新页(继承设计 carrier + 模板 sample 文案)之后,前端自动
`POST /api/v3/albums/[uuid]/compose-append` → `albumService.composeAppend` 只为新章建
`kind='compose'` job、转发一份**空 `coverSlots`/`endingSlots`、只含新章**的 `/v3/compose`
请求(Agent 侧全局批次因此跳过,不写封面不动字体)。回调 `handleV3ComposeCompleted` 按
`agent_jobs.meta.composeAppend` 走缩小版分支:合并前先按**当前** draft 核对每个
`pageIndex` 的照片归属(章归属守卫,`filterAppendComposePagesTexts`)——compose 在 Agent
侧跑的这几分钟里页序可能被 `reorderPages` / 设计 Agent 的 `move_pages` 重排,与派发范围
无交集的页跳过不写,防止把新章文案写进一个此刻其实是老页的位置;真正合并的页数回填进
`agent_jobs.meta.composeAppend.writtenPages`,`stage`/封面/字体/其余页一律不动。
`GET /api/v3/albums/[uuid]/design` 新增 `lastComposeStatus`(job 状态)与
`lastComposeWrote`(是否真写出了页,`writtenPages>0`;非追加单/未完成 → `null`)供前端
轮询区分「COMPLETED 但整章掉队」与「真写好了」。轮询走 `?light=1` 轻通道
(2026-10-29:只查 job 派生态四字段,不做整书加载;首次弹卡/全量仍走无参版)。`composeAppend` 撞在途唯一索引时只有
在途单确实是同 scope(或范围更宽)的追加成稿才当幂等重入,否则 `VALIDATION_FAILED`
(不会把撞上全书成稿/别的追加范围的本批章无声吞掉)。书未设计(没有封面/封尾 carrier)
时 `composeAppend` 直接返回 `composed:false`,不建 job、不调 Agent —— 新页文案维持等选
封面时随全书成稿一起写的现状。

Key files:

- `src/lib/generation/client.ts`: browser-side submit/retry/select-layout helpers.
- `src/services/generation/generation-service.ts`: creates jobs, reserves the layout job, calls Agent.
- `src/services/album/album-service.ts` (`applyDesign` / `composeAppend`): 前者校验设计选择、
  建 `compose` job 并派发全书成稿;后者给已设计的书追加照片后建同 kind 的窄口径 job。
- `src/app/api/v3/albums/[uuid]/compose-append/route.ts`: 追加范围成稿路由薄壳。
- `src/services/album/design-apply.ts`: 设计环节的确定性应用层(封面组规则、carrier sweep、
  组页、字体兜底、逐页深色墨),零 AI。其中 `reconcileDraftDesign` 是
  `draft.design` 与页面真相的对账(2026-08-29 评审 Critical 1):设计 Agent 的
  `apply_book_style` 整本换风格时只改 pages,`persistDesignChat` 落库时据此把
  外观三件套(`pageBackground`/`coverColorway`/`interiorSeed`)对回页面上实际的
  `#pageBackground` carrier —— 不对账的话追加照片那条路会按**旧风格**给新页派色
  (刷成纯白的书里插进一页深红)。它是自证式的:现状解释得了页面就原样返回同一个
  对象,解释不了且能自证出新状态才改写,两条都对不上就不猜。
- `src/app/api/v3/internal/job-progress/handler.ts`: Agent callback sink。
- `src/app/api/v3/internal/photo-bytes/`: design-agent 的 `look_at_photos` 取图口
  (2026-09-09)。鉴权同上(`AGENT_SHARED_SECRET`)。请求体只收 `albumId` + `photoIds`,
  **不收 R2 key** —— key 由服务端从 `(albumId, photoId)` 推导、用 `album_photos` 校验
  归属;收 key 会让那把 secret 变成整桶任意对象的读取钥匙。没有服务端缩图(apps/web
  没装图像库),靠预算兜住模型请求体,超了如实报给模型。预算按 **base64 之后**的大小
  算(单张 2.5MiB / 单次 3.5MiB):这个口用普通 JSON 返回 base64,编码涨 4/3,按原始
  字节记预算的话取满就是 8MB 响应体,顶穿 Vercel 的 4.5MB —— 那不是「跳过几张」,
  是整次 500,兜底路径直接废。
- `src/app/api/v1/albums/[uuid]/photo-masks/urls/`: 抠图 mask 的签名 GET(2026-09-09)。
  渲染侧按 photoId 问,只有真有 `profile.maskKey` 的照片才出 URL;没出的浏览器退回自己
  那套抠图。key 同样由 `(albumId, photoId)` 推导,归属走 `collaborationService.requireAccess`。
- 设计对话的滤镜落库:design-agent **不写库**,它把本轮累计的 `photoFilterPatch` 随
  `/api/chat` 响应带回,`persistDesignChat` 调 `applyAgentPhotoFilter` 在 album 行锁内
  落 `albums.photo_filter`。**这一步独立于 `committed`** —— 滤镜走 `settingsRevision`,
  不进页面 `version`,只调色不改版面的一轮 `committed` 是 false,拿它当闸门会让调色
  永远存不下来。

### compose 回调三段式(2026-10-29)

成稿回调(`job-service.handleV3ComposeCompleted`)分三段:A 短读事务无锁预检 baseline
(早失败)→ B 锁外计算(merge 纯函数内部全书烘 HTML)→ C 短写事务锁内 baseline **重验**
(`AI_RESULT_STALE` 零写入)+ CAS + 落库。行锁只在 C 持毫秒级;并发编辑与成稿落库互不
排队。改这段时守住两条:重验失配必须零写入;CAS(transitionStatus)必须在 C 的锁内。

## Browser Data Boundary

- **建书照片直传 R2**(照片字节永不进 Vercel 请求体)。曾经 `POST /api/v3/albums` 把每张
  800px 预览的 base64 内联进 body,27~50 张就撞 Vercel 4.5MB 的
  `FUNCTION_PAYLOAD_TOO_LARGE`(413,且响应体是 text/plain,客户端 `res.json()` 直接抛
  SyntaxError)。现在分两步:
  1. `POST /api/v3/albums/upload-urls` —— 只收 photoId 列表,回一个服务端签发的
     `uploadSessionId` + 每张一个 30 分钟的预签名 PUT。**不建书、不扣积分、不写库**,
     所以用户中途放弃不会留下空相册和挂着的 hold;游客同路(`getAuthUser`),但在这里
     就按 `ANON_MAX_PHOTOS_PER_GENERATION` 卡住,免得这个端点变成纯写 R2 的白嫖通道。
  2. `POST /api/v3/albums` —— body 只带 `uploadSessionId` + 元信息(100 张约 12KB)。
     服务端在**建库之前**从 R2 取回字节(`analyzeUploadService.collect`),拼成与内联
     时代一模一样的 `V3AnalyzeRequest` 转发 agent,engine 侧零改动。少一张就抛
     `ANALYZE_UPLOAD_INCOMPLETE`(409,只回个数不回 photoId),不留半本书。
  - key:`analyze-uploads/{userId}/{uploadSessionId}/{photoId}.jpg`。单张 ≤800KB,与旧
    路径的 `V3AnalyzeImageDataUrl` 同一道闸(预签名 PUT 本身不带体积约束,所以这道闸
    在读回来时补)。
  - **运维前置:R2 上必须给 `analyze-uploads/` 前缀配生命周期规则(建议 1 天过期)。**
    字节在建书成功后几分钟内就被消费完,应用层不删它们;中途放弃的上传、以及每次
    重试都会换新 `uploadSessionId` 留下的上一轮对象,全靠这条规则回收。没配就是无上限
    的存储成本。
  - `POST /api/v3/albums/[uuid]/retry` **不走**这条路:它仍把全书照片内联重发,用的是
    `RetryBodySchema`(base64 必填),因此仍受 4.5MB 限制,大书重试会 413。要治的话最
    省事的走法是让它也从 R2 读 —— 字节建书时已经在那儿了。
- The canonical photo original is now a compressed, unfiltered JPEG derivative (long
  edge 3400px, q0.82, built by `store.ts`'s `getCanonicalUploadBlob`) uploaded to a
  private R2 bucket at `photo-originals/{albumId}/{photoId}.jpg` via presigned PUT +
  confirm; private reads use `r2.signGetUrl` (300s TTL). The raw camera file itself
  still never leaves the browser.
- `src/lib/photo/compress.ts` creates upload-sized image data.
- `src/lib/photo/store.ts`'s IndexedDB `originals` store is a **cache**, not the sole
  holder: `getBlob` falls back to an injected `RemoteOriginalFetcher` on local miss
  (in-flight dedup; `boardbg-`-prefixed and otherwise-invalid ids are excluded from
  remote fallback) and backfills the cache via `toMemoryBackedBlob`.
- `src/lib/photo/cluster.ts` derives opaque grouping labels.
- `src/lib/photo/lut/engine.ts` is browser-only. Unsupported WebGL/resource/render
  failures keep the exact original/base blob and log a diagnostic warning; Web and
  both Agents never process photo-filter pixels.
- PDF/JPG/Live exports, manual snapshots, and cover thumbnails all resolve the same
  effective filter in the browser; Web only persists state and issues R2 presigned URLs.
- `usePhotoOriginalSync` (wired into editor-v2 `EditorBook` in `EditorPort.tsx` and
  into `MobileEditorRoot`) runs on mount: probes the server-uploaded set via
  `.../photo-originals/urls` (chunked 300), uploads only the delta (batch 50, PUT
  concurrency 3), and confirms any still-missing entries. Resumable and idempotent —
  every run re-probes before uploading, so a photoId already confirmed server-side is
  skipped and a partial run just leaves it in the next diff.

## Photo Filters and Derived Artifacts

`albums.photo_filter` stores one normalized book default plus optional per-photo
overrides; an explicit `null` override means original. Strength is quantized to 5%
steps, and `effectiveRenderVersion` produces one stable `pf-v1` version per photo.
The closed 26-LUT manifest lives in `src/lib/photo/filter-state.ts`. Generated static
assets are deterministic: one combined 17³ thumbnail payload plus 26 individual 33³
full payloads under `public/luts/`; source `.cube` files are intentionally not tracked.

抠图(cutout)与 LUT 并列,同住 `albums.photo_filter` 的 `cutouts` 记录里 —— 一个真相源、
一次行锁、一个 normalize。它**只认 `true`**,关掉是删键(允许 `false` 会让「没抠」有两种
表示,`renderVersion` 与派生缓存 key 立刻有歧义),且没有 album 级默认值。派生管线里的
顺序是**先 LUT 后抠图**(LUT 要在完整 RGB 上算);抠图产物带 alpha,所以快照存 WebP
而不是 JPEG。

alpha 从哪来有**两条路,优先服务端**(2026-09-09):

1. **服务端分割 mask**(`isnet-general-use`,1024²)。`services/album/photo-mask-service.ts`
   的 `ensureCutoutMasks`:取 R2 规范原图 → CLIP worker 的 `/internal/photo-profile`
   (`persistMask=true`)→ mask 写 `photo-masks/{albumId}/{photoId}.png` → 回填
   `album_photos.profile.maskKey`;渲染侧经 `/api/v1/albums/{uuid}/photo-masks/urls`
   换 300s 签名 GET 取回。尽力而为:R2 写成功才回填 maskKey(指向不存在对象的 maskKey
   比没有更糟),单轮上限 8 张,没跑完下一轮自己补。

   判据只有一条 —— **「现在开着抠图但还没 maskKey」**,所以两条路都覆盖,同一个按钮的
   质量不取决于是谁点的:
   - **Agent 开的**:`persistDesignChat` 落完滤镜后同步调一次(那一轮本来就在等)。
   - **人手点的**:滤镜 PATCH **不生成 mask**(isnet 单张 ~4s,挂上去用户点一下要等
     几十秒;而 Vercel 上「响应之后再跑」的浮空 Promise 不保证执行,也不能在 PATCH 里
     fire-and-forget)。改由浏览器在滤镜存好之后**不等结果**地打
     `POST /api/v1/albums/{uuid}/photo-masks` —— 请求体是空的,photoIds 由服务端自己从
     `albums.photo_filter.cutouts` 读。触发时机是 `cutoutSignature` 变化(挂载时本来就
     开着的那批也算),所以存量书、上一轮超上限没跑完的、推理挂了的,下次进编辑器都会
     自己补上。mask 到货后 `photoStore.forgetPhotoMasks` + 重解一遍图 URL —— 不清记忆的话
     这一整个会话都停在兜底那版,用户得刷新。
2. **浏览器端漫水填充**(`src/lib/photo/cutout/cutout-math.ts`)—— 只是**兜底**。它没有
   语义:主体与背景同色、背景杂乱时基本吃不动(2026-08-29 实测棚拍人像 5 张 0 张能用,
   自动抠图当时正是因此被否决)。拿不到服务端 mask 才走它。

画板与导出共用 `store.ts` 里同一个 `applyCutout` 执行点、同一张 mask,两边不会一个抠了
一个没抠(导出此前压根不抠图)。派生/URL 缓存 key 带抠法维度(`@cut1` / `@cut1m`),
mask 到货后不会被先前那份兜底产物喂回来。两条路都遵守「抠不动原样退回入参」。
⚠️ 已知欠账:`effectiveRenderVersion` **不含** mask 维度(升它会让所有存量分享快照一次性
失配)。所以「先用兜底备份过、mask 之后才到货」这个组合,分享快照里仍是那份兜底像素。

**降级必须有声音**(这批一路在打的病就是「东西造好了、某一环没接、没人知道」):
没配 `AGENT_CLIP_BASE_URL` 时整条链路会退回漫水填充,功能看着"上线了"、用户拿到的还是
被啃残的抠图。所以 —— 运行期 `ensureCutoutMasks` 用 warn 级 + 固定前缀
`'cutout mask degraded: …'` 报,并把 `reason` 分成 `clip-not-configured`(改配置)与
`clip-call-failed`(查 worker)两种,返回值里也带 `degraded`;启动期 `productionWarnings`
在真生产缺配置时再喊一次。**都不硬失败** —— 断网 / worker 挂了的时候,退回兜底仍然比整个
抠不了强。只有「配了 `AGENT_CLIP_SECRET` 却没配 base URL」这种半配才当场抛。

Changing the filter row-locks the album, persists only normalized filter state,
invalidates stored PDF and cover-thumbnail metadata, and moves a `COMPLETED` album
back to `EDITING`. 同值重写是**空操作**(`photoFilterStatesEqual`,归一化之后比较):
不判这一条的话,用户再问一句「确认下调色」让 Agent 把同一份滤镜再写一遍,PDF 链接和
封面缩略图就凭空消失、书还被打回 `EDITING`。 Cover thumbnail signing returns an opaque SHA-256
`coverRevision` bound to normalized filter state, album `updatedAt`, and page 0.
The immutable key is
`cover-thumbs/{userId}/{albumId}/{coverRevision}.jpg`; confirmation re-locks and
recomputes the revision, so a stale upload cannot replace a newer cover state.

## Public Share Snapshots

`POST /api/v1/albums/[uuid]/share` freezes a new public share from one consistent
album state. The service holds the album row lock while checking ownership, reading
the current draft/final pages, comparing every referenced photo's recorded snapshot
version with its effective filter render version, and upserting `album_shares`.
Frozen `photoUrls` contain only page-referenced photos and always use immutable
versioned R2 keys.

Both snapshot endpoints accept only
`{ entries: [{ photoId, renderVersion }, ...] }`. The browser PUTs exact filtered
display JPEGs to
`photo-snapshots/{userId}/{albumId}/{photoId}/{renderVersion}.jpg`; confirmation
records only successful entries. Legacy unversioned rows remain readable for album
fallback display, but they never satisfy creation of a new share.

If any referenced photo lacks the exact current version, the endpoint returns
`409 PHOTO_SNAPSHOT_VERSION_MISSING`; its message is only the numeric missing count
(never photo IDs or render versions). Desktop and mobile translate that code/count
to localized backup guidance. The failed attempt does not replace an existing share
token or snapshot, and public reads never mutate already-frozen shares.

## Page HTML Truth (C 方案)

- 排版/设计落库时每页烘成 HTML(`services/album/bake-html.ts`),draft 页的 `html`
  是页面唯一真相;读路径对存量 draft 现场烘 —— draft_pages 拆表后编辑器读点走
  `loadStoryDraft`(行优先,`bake:true` 保持兜底烘制),legacy 路径仍是 `readStoryDraft`。
- 画板(PagePreview/FlipBook)优先渲染存库 html(`components/album/page-html-dom.ts`
  解析 `{{IMG_SRC}}` token → blob URL);无 html 回退模板即时渲染,再缺回退 React 组件。
- 用户改字走 html 原位补丁(锚点 `data-text-key`),AI/用户手工版面不被覆盖;
  换模板/主题一键会从模板重烘(手工版面重置,属预期)。
- PDF 导出只剩栅格路径(`lib/pdf/render-raster.ts`,html2canvas 截存库 html);
  矢量 PDF 路径已退役。
- **改模板不会自动修好老书**:`bakePageHtml` 对已带 `html` 的页直接跳过,存量页永远
  停在烘制那一刻的模板形态。模板几何出过错(如 mag-09 的槽被外层定位推出页面)时,
  老书要靠一次性维护接口补,且必须走**外科式补丁**而不是清空重烘 —— 重烘会抹掉用户改过
  的字/颜色/字体和 design-agent `write_page_html` 写下的手工版面。先例:
  `services/album/repair-mag09-html.ts`(纯字符串补丁)+ `repair-mag09-pages.ts`
  (扫三处存储:`draft_pages.page.html`、`albums.draft_json.pages[].html`、
  `album_shares.snapshot_json.pages[].htmlJson`;定稿的 `album_pages` 不存 html、
  读时现渲,自动吃到修复)+ `api/v1/admin/repair-mag09-pages`(默认 dry-run,
  `?apply=1` 才写库,幂等)。

## Database Boundary

Drizzle schema lives in `src/db/schema.ts`.

Core tables:

- `albums`: album status, stage, draft/final layout JSON, normalized `photo_filter`,
  versioned photo-snapshot metadata, PDF/cover derivative metadata.
- `album_photos`: per-photo canonical-original upload state — composite PK
  `(albumId, photoId)`, `status` (`uploaded`/`missing`), `width`/`height`/`bytes`.
  `upsertMany` never downgrades an existing `uploaded` row back to `missing`
  (CASE-guarded). `countByStatus` backs `getDetail`'s
  `photoOriginals: {uploaded, missing}` projection, which feeds `albumLiveSignature`
  polling. Deleting an album row-locks and deletes its `album_photos` rows in the
  same transaction.
- `album_pages`: finalized page rows.
- `album_messages`: conversation/history rows where still used by Web.
- `agent_jobs`: async Agent job state and callback progress。`kind` 枚举在迁移 `0020` 里
  新增了 `'compose'`;PG 不允许在同一个事务里使用刚加的枚举值,而 drizzle 把待跑迁移放进
  同一个事务,所以将来任何引用 `'compose'` 的迁移(写数据、加带该值的约束/索引/默认值)
  必须与 0020 **分批部署**:0020 先单独跑完提交,下一批再跑用到 `'compose'` 的迁移。
- `credit_holds` / `credit_ledger`: generation credit accounting.
- `users`, `sessions`, `accounts`, `verifications`: better-auth tables.
- `customers`, `subscriptions`: 历史 billing provider 映射表(Stripe 2026-06 下线、
  Creem 2026-11 删除通道)。`customer_provider` 枚举里仍留着 `'stripe'`/`'creem'` 两个
  历史值,只为既存数据与 Drizzle 迁移兼容 —— **当前没有任何代码路径写入**。支付宝通道
  不建 customer 行,幂等靠 `credit_ledger.external_event_id`。

Routes should stay thin: auth, parse body, call a service, return `ok()` or `fromException()`. Business rules belong in `src/services/*`; direct DB access belongs in repos.

错误路径只有两条,别自己造第三条:

- `fromException()` 是 500 的唯一出口。它现在会打出 PG 错误的 `code/detail/hint` 和三层 `cause` 链(drizzle 把真因包在 `cause` 上),并对这条路径 `Sentry.captureException`。路由自己 catch 后转成 500 响应、没有 throw,Next 的 `onRequestError` 抓不到,所以 5xx 报不报得出去全看上这一步 —— 2026-12-03 之前漏了,GlitchTip 里一条 5xx 都没有。
- 旁路接口(`/api/v1/events` 埋点)不允许因为自己的故障给调用方 500:写库失败就返回 `accepted:0 + reason`,再单独上报。一次 DB 抖动不该变成访客眼前的错误页。

连接层偶发错误(ECONNRESET / CONNECTION_CLOSED / PG 57P0x)用 `src/db/transient.ts` 的 `withDbRetry` 包一次,**只**能用幂等或重复无害的调用点(埋点插入、清理任务);SQL 语义错误(唯一约束、语句超时)它会直接抛,不会重试放大。连接串别写 `postgres` 这种通用主机名。**这段是历史:自建 GlitchTip 已于 2026-12-13 下线,web 不再挂任何错误上报网络**,告警改走 HertzBeat 探活;当年 web 同时挂在 `glitchtip-net` 上,而 GlitchTip 的 compose 里也有个叫 `postgres` 的服务,Docker 内嵌 DNS 会把 `postgres` 解析到它那儿(那边 `ssl=off`,而本项目的 db 客户端对非 localhost 强制 `ssl:'require'`,握手直接被 reset)。2026-11-24~12-03 的实际事故就是这么来的:8 天里 web 一条 SQL 都没成功,而首页是 ISR、健康检查不碰库,所有监控全绿。生产 compose 给库挂了 `yujee-db` 别名,`single.env` 的 `DATABASE_URL` 也用它;健康检查用 `/api/v1/health?deep=1`(会真打一次库),冒烟和部署巡逻都走这个。

数据库客户端在生产环境用 300s `idle_timeout`(dev/测试仍是 20s),别把生产改回几十秒 —— 本站流量极低,短回收等于每个请求都要新建 TCP+TLS,建连抖动会直接落到用户身上。反过来也别在 dev/测试里调到几百秒:postgres.js 的 idleTimer 与 socket 都不 unref,池会把 node 事件循环拖住,测试进程跑完用例后会挂到连接过期才退出。

## Commands

```bash
pnpm --filter @yujee/web dev
pnpm --filter @yujee/web typecheck
pnpm --filter @yujee/web sitemap:check   # sitemap lastmod 时效,见 src/lib/seo/freshness.ts
pnpm --filter @yujee/web db:generate
pnpm --filter @yujee/web db:migrate
```

跑 Web 测试(两种等价,`--filter` 会把 cwd 设成本包目录,env 照常加载):

```bash
cd apps/web && pnpm test
pnpm --filter @yujee/web test    # 从仓根跑,等价
```

**真正要小心的是仓根的 `pnpm test`**(即 `pnpm -r test`):它撞到第一个失败的包就中断,
后面的包一个都不跑。contracts 先失败时,web 这 1900+ 个测试根本没机会执行,而输出看起来
"只坏了一处"。改了 web 就明确跑上面两条之一,别拿仓根 `pnpm test` 的结果替代。

测试文件住在 `src/**/*.test.ts` 和 `scripts/**/*.test.ts` 两处(见 package.json 的 test
glob)。**跨包 import design-agent 源码的测试只能放 `scripts/`** —— design-agent 内部一律
用带 `.ts` 扩展名的 import,而 apps/web 的 tsconfig 没开 `allowImportingTsExtensions`,
放 `src/` 下会被 `include: src/**` 拉进类型检查、把整棵 design-agent 源码树拖进来报 TS5097。
`scripts/` 不在 include 里,测试照跑。

如果确实看到大量 `DATABASE_URL is not reachable; skipping`,那是本地缺 `apps/web/.env.local`
或库没起,不是跑法问题 —— 那种情况下真库集成测试会假跳过,输出一片绿但一条 DB 断言都没跑。

## Environment

Defaults live in `src/lib/env.ts`. Common fields:

| Name | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection |
| `DATABASE_SSL` | PG 连接 TLS 覆盖:`disable` / `prefer` / `require` / `verify-full`。未设走启发式 —— 本地(localhost/127.0.0.1)免 TLS,其余 `require` |
| `AGENT_BASE_URL` | 生成 Agent base URL, default `http://localhost:8001` |
| `AGENT_SHARED_SECRET` | Bearer secret shared with 生成 Agent |
| `AGENT_CLIP_BASE_URL` | 2GB CLIP worker(`yujee-agent-clip`)base URL。**不是** `AGENT_BASE_URL` 那台:`/internal/photo-profile` 只在它上面开。可选,没配 = 抠图 mask 能力不存在,渲染退回浏览器端 |
| `AGENT_CLIP_SECRET` | CLIP worker 的 bearer,未设则回落 `AGENT_SHARED_SECRET`(与 engine 的 `grouping_clip_secret or agent_shared_secret` 同一条回落规则) |
| `DESIGN_AGENT_BASE_URL` | 设计 Agent base URL, default `http://localhost:8787` |
| `DESIGN_AGENT_SHARED_SECRET` | Bearer secret shared with 设计 Agent(未设则不带鉴权头) |
| `WEB_BASE_URL` | Web origin used in callbacks; **国内生产** = `https://outman.press`（无尾斜杠，better-auth `baseURL` + CSRF trustedOrigins） |
| `BETTER_AUTH_SECRET` | Auth signing secret |
| `WAFFO_*` | Billing(海外卡通道,2026-08 起) |
| `ALIPAY_*` | Billing(国内通道·电脑网站支付)。`ALIPAY_APP_ID` / `ALIPAY_PRIVATE_KEY` / `ALIPAY_PUBLIC_KEY` 缺任一即 `BILLING_NOT_CONFIGURED`(503);`ALIPAY_SELLER_ID` 可选;`ALIPAY_ENV` 决定网关(`sandbox` 默认);`ALIPAY_PRICE_PACK_1/4/10` 是人民币三档售价,由经营者填,代码不含默认值,缺配置则该档不可购买 |
| `CREEM_*` | Billing(仅在途订单 webhook 兜底) |
| `R2_*` | PDF/thumbnail storage,以及 AI 生图产出的原图 |
| `IMAGE_PROVIDER` | AI 生图走哪家:`gemini`(海外默认)/ `ark`(国内生产:火山直连)/ `kexiang`(中转站 SeeDream4.5 异步任务 API,已合入备用) |
| `GEMINI_API_KEY` | 生图 provider = gemini 时必需;缺则生图入口返回 501 |
| `KEXIANG_API_KEY` | 生图 provider = kexiang 时可省:缺省复用 `ARK_API_KEY` 并自动剥 `sk-` 前缀(任务 API 用 x-api-key 原始 key) |
| `ARK_IMAGE_API_KEY` | 生图 provider = ark(国内生产)时必需,优先于 `ARK_API_KEY`;也是 `scripts/gen-board-bg.ts` 的 key |
| `ARK_API_KEY` | kexiang 生图的缺省 key 来源(剥 sk- 后用);ark 的回落。engine 侧同用此变量(中转站 key) |

**真生产**下,这七个变量必须显式提供,缺任何一个当场抛(一次报全):
`DATABASE_URL` · `WEB_BASE_URL` · `BETTER_AUTH_SECRET` · `AGENT_BASE_URL` ·
`AGENT_SHARED_SECRET` · `DESIGN_AGENT_BASE_URL` · `DESIGN_AGENT_SHARED_SECRET`。
这是刻意的:漏配一个 Vercel 变量应该当场崩,而不是带着 `dev_secret_replace_me` 静默上线。

**部署清单里另有一对不硬失败、但漏了就静默降级的变量**:`AGENT_CLIP_BASE_URL`
(2GB CLIP worker 的地址,**不是** `AGENT_BASE_URL` 那台)与可选的 `AGENT_CLIP_SECRET`
(不设则回落 `AGENT_SHARED_SECRET`)。漏配的后果不是报错,是**所有抠图退回浏览器端的
漫水填充** —— 用户拿到被啃残的主体、界面上零提示。真生产缺它时启动会打一条
`[config] AGENT_CLIP_BASE_URL 未配置…` 的告警(`productionWarnings`),运行期每次降级
再打一条 `cutout mask degraded: …`;两处都不抛,因为断网/worker 挂了时退回兜底仍然强过
整个抠不了。只配 `AGENT_CLIP_SECRET` 不配 base URL 属于半配,**当场抛**。

「真生产」的判定是 `VERCEL_ENV === 'production'`,**不是 `NODE_ENV`** —— Vercel 的
preview/development 构建同样跑在 `NODE_ENV=production` 下,只看 NODE_ENV 会让每个 PR
预览构建都炸(Preview 环境本就缺 `DATABASE_URL`)。没有 `VERCEL_ENV` 时(Fly/Docker
自托管)才回落到 `NODE_ENV`。本地 dev/test 完全不受影响,零配置仍然起得来。
实现与测试:`src/lib/env.ts` 的 `assertProductionEnv` / `src/lib/env.test.ts`。

另有一条条件性守卫,不在上面那七个的无条件清单里:

### 支付宝(国内通道)

`ALIPAY_APP_ID` / `ALIPAY_PRIVATE_KEY` / `ALIPAY_PUBLIC_KEY` 三把缺任一,
`alipayService` 一律抛 `BILLING_NOT_CONFIGURED`(503),不会生成一个签不出来的跳转 URL
——用户看到支付宝的"验签失败"页比 503 更难排查。`ALIPAY_ENV` 决定网关地址,沙箱密钥
打到正式网关必然验签失败,因此默认 `sandbox`,上线前显式切 `prod`。

异步通知 `/api/webhooks/alipay` 与海外通道的 JSON 契约不同:支付宝只认字面量 `success`
(否则按 4h/8h 阶梯重试 24 小时),失败回 `failure`,所以这条路由不复用 `fromException`。
验签通过后还要过四道门:`app_id` 必须是我们(配了 `ALIPAY_SELLER_ID` 时再核对收款方)、
`trade_status` 只认 `TRADE_SUCCESS`/`TRADE_FINISHED`、`total_amount` 必须等于
`ALIPAY_PACK_PRICE_CNY` 里的定价、同一 `trade_no` 重复通知按
`credit_ledger.external_event_id` 幂等跳过(键 `alipay:${trade_no}`)。

价格:页面上的 `priceUsd` 只是参考展示,真实收款金额一律取
`ALIPAY_PRICE_PACK_1/4/10`(人民币,元)。**代码里不写人民币默认价、也不按汇率折算**
——定价由经营者给,缺配置就关单。只有一条通道,`ACTIVE_CHECKOUT_PROVIDER` 恒为
`alipay`;将来加回海外卡时,币种展示必须与通道同批改,否则页面显示 `$`、实扣 `¥`。

## Change Notes

- Keep browser-only photo/GPS logic out of server services.
- Do not store base64 image payloads in Postgres or R2.
- Keep Web as the owner of album/job persistence and callback merging.
- 改动调后端的 Web 路由前,先看对应服务的真实 surface(`engine/src/api/routes.py` 或
  `packages/design-agent/src/web/album-server.ts`);已删的端点不要当成在用的行为写进文档。
- Web 与两个 Agent 必须同版本部署。跨服务契约是手工镜像、无 codegen,只部署一边会契约漂移。
  国内所有服务 merge 到 main 即自动部署(五容器同批重建,见 `deploy/china/README.md`)。

<!-- doc-scope
paths: apps/web/src/app/api/**, apps/web/src/lib/agent/**, apps/web/src/lib/env.ts, apps/web/src/services/**
checked-at: e1ff8b47
fingerprint: 538ec58e1f46
-->
