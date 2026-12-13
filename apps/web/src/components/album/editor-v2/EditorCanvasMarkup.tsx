'use client';

// EditorBook 的静态画布骨架(#paneCenter 子树)。纯展示:imperative 行为全部由
// EditorBook 的挂载 effect 按 id / data-* 取到这些节点后接管,这里不持有状态。
// 2026-12-13 从 EditorBook.tsx(5522 行)拆出的第一块 —— 除 locale 外零依赖。
import { pick } from '@/lib/i18n/pick';
import type { Locale } from '@/lib/i18n/routing';

export function EditorCanvasMarkup({ locale }: { locale: Locale }) {
  return (
    <main className="pane pane-center flex flex-col overflow-hidden relative md:order-3 md:flex-1" id="paneCenter">
      {/* 垫底背景层:固定舞台底,书浮在其上。仅预览模式显示(overview-on 时 CSS 隐藏)。
          applyBoardBackground 命令式设 background;data-on 控制默认中性态。 */}
      <div className="board-bg" id="boardBg" data-on="0" aria-hidden="true" />
      <div className="book-stage w-full flex-1 flex items-center justify-center px-4 pt-8 pb-16 overflow-auto relative">
        <div className="canvas-hint" data-i18n="canvasHint">
          {pick(locale, { zh: '切换到编辑模式，点击可手动编辑', en: 'Switch to edit mode · click to edit manually' })}
        </div>
        <div className="book bg-surface flex relative" id="book">
          <div className="page page-left bg-surface" id="pageLeft" />
          <div className="page page-right bg-surface" id="pageRight" />
          <div className="flipper" id="flipper">
            <div className="leaf front" id="leafFront" />
            <div className="leaf back" id="leafBack" />
          </div>
        </div>

        {/* 收集态画板:排版前(authoring + pages 为空)显示当前采访章的照片平铺网格,
            替代空版式书。renderCollectGrid 往里填内容;bodyEl 的 collect-on 类切换可见性。
            排版完成后 pages 非空 → 从不进收集态 → 这块始终隐藏。 */}
        <div className="collect-board" id="collectBoard" />

        <div className="book-overview" id="bookOverview">
          <div className="ov-grid" id="ovGrid" />
        </div>

        {/* 底部控制(2026-07-15 拍板):翻页 pill 居中挂在预览下方,缩放只留一个
            百分比数字(点它复位;缩放操作走 ⌘/Ctrl+滚轮/捏合,+/− 按钮删除);
            视图切换单独一个 pill 在右下、按钮更大。 */}
        <div className="zoom-ctrl">
          {/* 预览模式只留上一页/下一页箭头,页码(#thumbInd)按用户拍板去掉。 */}
          <span className="nav-seg flex items-center gap-1.5">
            <button className="zoom-btn" data-thumbnav="-1" data-i18n-title="prevPage" title={pick(locale, { zh: '上一页', en: 'Previous page' })} aria-label={pick(locale, { zh: '上一页', en: 'Previous page' })}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5"><polyline points="15 18 9 12 15 6" /></svg>
            </button>
            <button className="zoom-btn" data-thumbnav="1" data-i18n-title="nextPage" title={pick(locale, { zh: '下一页', en: 'Next page' })} aria-label={pick(locale, { zh: '下一页', en: 'Next page' })}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5"><polyline points="9 18 15 12 9 6" /></svg>
            </button>
            <span className="zoom-sep" />
          </span>
          <span className="zoom-pct" id="zoomPct" data-action="resetZoom" data-i18n-title="resetZoom" title={pick(locale, { zh: '点击复位缩放', en: 'Click to reset zoom' })}>100%</span>
        </div>
        <div className="ctrl-dock">
          <div className="view-ctrl">
            {/* 视图切换两档:预览模式(翻页书)/ 画布模式(无限画布)。悬停气泡由
                [data-tip] CSS 出;运行时换语言走 data-i18n-tip(setLang 同步)。 */}
            {/* 画板(编辑)按钮在左、且默认 active —— 现在排完版默认进画板,主视图排首位。 */}
            <button
              className="zoom-btn view-btn active"
              id="viewCanvasBtn"
              data-action="viewCanvas"
              data-tip={pick(locale, { zh: '画布模式', en: 'Canvas mode' })}
              data-i18n-tip="canvasMode"
              aria-label={pick(locale, { zh: '画布模式', en: 'Canvas mode' })}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>
            </button>
            <button
              className="zoom-btn view-btn"
              id="viewBookBtn"
              data-action="viewBook"
              data-tip={pick(locale, { zh: '预览模式', en: 'Preview mode' })}
              data-i18n-tip="previewMode"
              aria-label={pick(locale, { zh: '预览模式', en: 'Preview mode' })}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5"><path d="M2 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H2Z" /><path d="M22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8Z" /></svg>
            </button>
            {/* 垫底背景:给画板换个底(纯色/图片)。预览、画板视图都生效。图层符号。 */}
            <button
              className="zoom-btn view-btn"
              data-action="openBoardBg"
              data-testid="board-bg-btn"
              data-tip={pick(locale, { zh: '垫底背景', en: 'Board background' })}
              data-i18n-tip="boardBg"
              aria-label={pick(locale, { zh: '垫底背景', en: 'Board background' })}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5"><polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" /></svg>
            </button>
            {/* 页序弹窗入口已迁进选中页气泡(elBar page 组,2026-08-02 迭代),
                工具栏不再放常驻按钮。 */}
          </div>
        </div>

        <div className="el-bar" id="elBar" role="toolbar" aria-label={pick(locale, { zh: '元素编辑工具', en: 'Element editing tools' })}>
          <div className="eb-group" data-group="text">
            {/* 颜色:自定义取色器(点开「填充」弹层,见 buildColorPanel)。面板挂在 elBar 根,
                文字组/页组共用同一个 —— 见下方 #ebColorPanel。 */}
            <span className="eb-ctrl">
              <button type="button" className="eb-color-trigger" data-edit-action="color-open" title={pick(locale, { zh: '颜色', en: 'Color' })} aria-label={pick(locale, { zh: '文字颜色', en: 'Text color' })}>
                <span className="eb-color-dot" data-color-dot />
              </button>
            </span>
            <span className="eb-sep" />
            {/* 字体:触发按钮 + 带搜索的字体面板(imperative 填充,见 buildFontPanel)。 */}
            <span className="eb-ctrl">
              <button type="button" className="eb-trigger eb-font-trigger" id="ebFontTrigger" data-edit-action="font-open" title={pick(locale, { zh: '字体', en: 'Font' })}>
                <span className="eb-font-name" id="ebFontName">{pick(locale, { zh: '字体', en: 'Font' })}</span>
                <svg className="eb-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
              </button>
              <div className="eb-panel eb-font-panel" id="ebFontPanel" />
            </span>
            <span className="eb-sep" />
            {/* 字号:可编辑数字 + 预设下拉。 */}
            <span className="eb-ctrl eb-size">
              <input className="eb-size-input" id="ebSizeInput" data-edit-action="font-size-input" inputMode="numeric" placeholder="--" aria-label={pick(locale, { zh: '字号', en: 'Font size' })} />
              <button type="button" className="eb-size-caret" data-edit-action="font-size-open" title={pick(locale, { zh: '字号预设', en: 'Size presets' })} aria-label={pick(locale, { zh: '字号预设', en: 'Size presets' })}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg></button>
              <div className="eb-panel eb-size-panel" id="ebSizePanel" />
            </span>
            <span className="eb-sep" />
            <button type="button" className="eb-btn" data-edit-action="bold" title={pick(locale, { zh: '加粗', en: 'Bold' })} aria-label={pick(locale, { zh: '加粗', en: 'Bold' })}><b>B</b></button>
            <button type="button" className="eb-btn" data-edit-action="italic" title={pick(locale, { zh: '斜体', en: 'Italic' })} aria-label={pick(locale, { zh: '斜体', en: 'Italic' })}><i style={{ fontFamily: 'Georgia,serif' }}>I</i></button>
            <span className="eb-sep" />
            <button type="button" className="eb-btn" data-edit-action="align-left" title={pick(locale, { zh: '左对齐', en: 'Align left' })} aria-label={pick(locale, { zh: '左对齐', en: 'Align left' })}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="15" y2="12" /><line x1="3" y1="18" x2="18" y2="18" /></svg></button>
            <button type="button" className="eb-btn" data-edit-action="align-center" title={pick(locale, { zh: '居中', en: 'Center' })} aria-label={pick(locale, { zh: '居中', en: 'Center' })}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><line x1="3" y1="6" x2="21" y2="6" /><line x1="6" y1="12" x2="18" y2="12" /><line x1="5" y1="18" x2="19" y2="18" /></svg></button>
            <button type="button" className="eb-btn" data-edit-action="align-right" title={pick(locale, { zh: '右对齐', en: 'Align right' })} aria-label={pick(locale, { zh: '右对齐', en: 'Align right' })}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><line x1="3" y1="6" x2="21" y2="6" /><line x1="9" y1="12" x2="21" y2="12" /><line x1="6" y1="18" x2="21" y2="18" /></svg></button>
            <span className="eb-sep" />
            <button type="button" className="eb-btn eb-primary" data-edit-action="edit-text" title={pick(locale, { zh: '编辑文案', en: 'Edit text' })} aria-label={pick(locale, { zh: '编辑文案', en: 'Edit text' })}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg></button>
          </div>
          {/* 页组:选中「页」时出,只有书页背景色(同一个取色器组件,带透明度 + 无背景)。 */}
          <div className="eb-group" data-group="page" style={{ display: 'none' }}>
            <span className="eb-ctrl">
              <button type="button" className="eb-color-trigger" data-edit-action="color-open" title={pick(locale, { zh: '书页背景色', en: 'Page background' })} aria-label={pick(locale, { zh: '书页背景色', en: 'Page background' })}>
                <span className="eb-color-dot" data-color-dot />
              </button>
            </span>
            <span className="eb-page-label">{pick(locale, { zh: '背景色', en: 'Background' })}</span>
            {/* 页序弹窗入口(2026-08-02 迭代):挪进选中页气泡,与背景色并排 ——
                功能作用于「这本书的页」,气泡是选中页的上下文位。样式走全项目
                统一的文字胶囊族(同图片浮层的 旋转/换图 一排,用户拍板)。 */}
            <button type="button" className="eb-pill" data-edit-action="reorder-open" data-testid="eb-page-reorder">
              {pick(locale, { zh: '调整页序', en: 'Reorder' })}
            </button>
            {/* 删除书页(2026-08-03 设计):同一排文字胶囊。只对内页显示 ——
                showElementToolbar 的 page 分支按选中页类目切显隐。 */}
            <button type="button" className="eb-pill" data-edit-action="delete-page" data-testid="eb-page-delete">
              {pick(locale, { zh: '删除此页', en: 'Delete page' })}
            </button>
          </div>
          {/* 图片编辑不再用 el-bar:选中图片=拖动平移(前后左右)+ 滑块/滚轮缩放 + 复位,
              全在图片浮层(img-edit-overlay)里完成。换照片/黑白已去掉。 */}
          {/* 共享取色器面板:挂在 elBar 根(不随 text/page 组显隐),文字组与页组的色点都开它。 */}
          <div className="eb-panel eb-color-panel" id="ebColorPanel" />
        </div>

        {/* ── 移动端编辑弹窗(bottom sheet):仅 max-width:767px 时替代浮标 #elBar。
            选中文字 → text 模式(内容 textarea + 颜色/字体/字号/粗斜体/对齐,颜色/字体为 sheet 内子视图);
            选中书页背景 → page 模式(色板 + 无背景)。改动实时预览;取消=按打开时快照还原,完成=落库重绘。
            PC 端此 sheet 永不打开(showElementToolbar 仅在移动端分流到这里)。 */}
        <div className="mes-overlay" id="mesOverlay" data-open="0" aria-hidden="true">
          <div className="mes-card" id="mesCard" role="dialog" aria-modal="true" aria-label={pick(locale, { zh: '编辑', en: 'Edit' })}>
            <div className="mes-grab" aria-hidden="true"><span /></div>
            <div className="mes-head">
              <button type="button" className="mes-hbtn mes-cancel" data-mes="cancel">{pick(locale, { zh: '取消', en: 'Cancel' })}</button>
              <span className="mes-title" id="mesTitle" />
              <button type="button" className="mes-hbtn mes-done" data-mes="done">{pick(locale, { zh: '完成', en: 'Done' })}</button>
            </div>
            <div className="mes-body" id="mesBody" />
          </div>
        </div>
      </div>

    </main>
  );
}
