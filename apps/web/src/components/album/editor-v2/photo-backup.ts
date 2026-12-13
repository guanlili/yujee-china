// 手动照片备份 + 留存状态 chip(photo-snapshot-design.md §5.1 / §5.4)。
//
// 从 EditorBook 的挂载 effect 按域搬出来的第二块(2026-12-13)。它只依赖注入的
// 查询器、文案函数和取回器,不碰画布其余状态;原地的调用点(repaintBook /
// applyLanguage / data-action 表)经返回的句柄调用,行为不变。
import { logger } from '@/lib/log/logger';
import { photoStore } from '@/lib/photo/store';
import type { PhotoFilterState } from '@/lib/photo/filter-state';
import {
  confirmPhotoSnapshot,
  putSnapshotBlob,
  signPhotoSnapshotUpload,
} from '@/lib/album/photo-snapshot-client';
import {
  collectSnapshotEntries,
  correlateSignedSnapshotUploads,
  createFrozenBackupPlan,
  filterSnapshotMismatches,
  prepareSnapshotBlobs,
  uploadCorrelatedSnapshots,
} from './filter-controller';

export type PhotoBackupDeps = {
  /** 画布根作用域内的选择器(与 effect 里的 $ 同源)。 */
  $: (selector: string) => Element | null;
  /** 语言感知的双语文案。 */
  aT: (zh: string, en: string) => string;
  albumId: string;
  /** 当前照片滤镜(可变,调用时取最新值)。 */
  getFilter: () => PhotoFilterState | null;
  /** 书里用到的 photoId 集合(去重)。 */
  bookPhotoIds: () => string[];
  /** 相册已确认的渲染版本表(挂载时的初始值)。 */
  initialRenderVersions: Record<string, string>;
  /** 游客门禁:是游客则带回跳登录并返回 true。 */
  guestGate: () => boolean;
};

export function createPhotoBackup(deps: PhotoBackupDeps) {
  const { $, aT, albumId, bookPhotoIds, guestGate, getFilter } = deps;
  /* ─── 手动照片备份(photo-snapshot-design.md §5.1)───
     用户点顶栏「保存」→ 把书里用到、本地有、尚未备份的照片的 display 档压缩图直传 R2。
     原图仍不上传。备份状态直接显示在「保存」按钮上:备份中 → 绿点「已备份」/ 红点
     「备份失败」,短暂展示后按钮回到默认(只图标)。点色由 CSS 按 data-backup-state 出。 */
  const snapshotRenderVersions: Record<string, string> = { ...deps.initialRenderVersions };
  const isBackedUp = (photoId: string) =>
    filterSnapshotMismatches(
      collectSnapshotEntries([photoId], getFilter()),
      snapshotRenderVersions,
    ).length === 0;
  type BackupState = 'idle' | 'backing-up' | 'backed-up' | 'failed';
  let saveRevertTimer: ReturnType<typeof setTimeout> | null = null;
  function setSaveState(state: BackupState) {
    const btn = $('[data-action="backupPhotos"]') as HTMLElement | null;
    if (!btn) return;
    if (saveRevertTimer) {
      clearTimeout(saveRevertTimer);
      saveRevertTimer = null;
    }
    btn.dataset.backupState = state;
    const label = btn.querySelector('[data-backup-label]');
    const text: Record<BackupState, string> = {
      idle: '',
      'backing-up': aT('备份中…', 'Backing up…'),
      'backed-up': aT('已备份', 'Backed up'),
      failed: aT('备份失败', 'Backup failed'),
    };
    if (label) label.textContent = text[state];
    // 成功/失败在按钮上短暂展示后,回到默认(只图标)。
    if (state === 'backed-up' || state === 'failed') {
      saveRevertTimer = setTimeout(() => setSaveState('idle'), state === 'failed' ? 2600 : 2000);
    }
  }
  // 相册留存状态 chip(breadcrumb 处):只讲图片安危 —— 书的文字/排版一直在云端,
  // 不会丢;有风险的是图片(未备份则仅在本机 IndexedDB)。三态按「书里用到的图」与
  // 「精确渲染版本表」的包含关系推导。挂载 / 备份完成 / 加图重绘时刷新。
  type BookStatus = 'none' | 'local' | 'cloud' | 'partial';
  function refreshBackupStatus() {
    const chip = $('.book-status') as HTMLElement | null;
    if (!chip) return;
    const ids = bookPhotoIds();
    let state: BookStatus;
    if (ids.length === 0) state = 'none';
    else {
      const backed = ids.filter(isBackedUp).length;
      state = backed === 0 ? 'local' : backed === ids.length ? 'cloud' : 'partial';
    }
    chip.dataset.bookStatus = state;
    const copy: Record<BookStatus, { label: string; tip: string }> = {
      none: { label: '', tip: '' },
      local: {
        label: aT('仅本地', 'On this device'),
        tip: aT(
          '文字和排版已存云端;图片只在这台设备,清缓存或换设备会变空白。点右上「保存」备份到云端。',
          'Text & layout are saved in the cloud; photos are only on this device — clearing cache or switching devices blanks them. Tap Save to back up.',
        ),
      },
      cloud: {
        label: aT('已存云端', 'Backed up'),
        tip: aT('图片已备份,换设备、清缓存都能看。', 'Photos are backed up — viewable on any device.'),
      },
      partial: {
        label: aT('部分备份', 'Partially backed up'),
        tip: aT('有新加的图还没备份,点「保存」补上。', 'Some newly added photos aren’t backed up yet — tap Save.'),
      },
    };
    const label = chip.querySelector('.book-status-label');
    if (label) label.textContent = copy[state].label;
    if (copy[state].tip) chip.title = copy[state].tip;
    else chip.removeAttribute('title');
  }
  let backingUp = false;
  async function backupPhotos() {
    if (guestGate()) return;
    if (backingUp) return;
    // Capture one immutable, normalized filter snapshot before any await. Every
    // photo render and renderVersion in this batch is derived from that same object.
    const plan = createFrozenBackupPlan(
      bookPhotoIds(),
      getFilter(),
      snapshotRenderVersions,
    );
    if (plan.pending.length === 0) return setSaveState('backed-up');
    backingUp = true;
    setSaveState('backing-up');
    try {
      // Missing local originals remain retryable. A filtered base fallback must
      // never be uploaded under the filtered immutable renderVersion.
      const prepared = await prepareSnapshotBlobs(
        plan,
        // 上传档(3400)而不是屏显档(1600):换设备后导出要拿它当源图,满页图槽
        // 在 scale 3 下要 ~3369px。见 store.ts 的 TIER_MAX_EDGE 注释。
        (entry, frozenState) =>
          photoStore.getTierBlobStatus(entry.photoId, 'backup', frozenState),
      );
      for (const entry of prepared.failures) {
        logger.error(
          {
            albumId,
            photoId: entry.photoId,
            renderVersion: entry.renderVersion,
          },
          'snapshot render unavailable; refusing versioned upload',
        );
      }
      // 一张本地都没有(比如换了设备)→ 没法备份,当失败提示。
      if (prepared.ready.length === 0) return setSaveState('failed');
      const requestedEntries = prepared.ready.map((item) => item.entry);
      const signed = await signPhotoSnapshotUpload(albumId, requestedEntries);
      // Reject missing, duplicate, unexpected, or version-mismatched signatures
      // before the first PUT. Correlation is by photoId + renderVersion.
      const correlated = correlateSignedSnapshotUploads(requestedEntries, signed);
      const uploaded = await uploadCorrelatedSnapshots(
        correlated.map((item, index) => ({
          ...item,
          blob: prepared.ready[index]!.blob,
        })),
        putSnapshotBlob,
      );
      if (uploaded.length === 0) return setSaveState('failed');
      // Confirm only the exact entries whose PUTs succeeded.
      await confirmPhotoSnapshot(albumId, uploaded);
      uploaded.forEach((entry) => {
        snapshotRenderVersions[entry.photoId] = entry.renderVersion;
      });
      const remaining = createFrozenBackupPlan(
        bookPhotoIds(),
        getFilter(),
        snapshotRenderVersions,
      ).pending;
      setSaveState(remaining.length === 0 ? 'backed-up' : 'failed');
    } catch {
      setSaveState('failed');
    } finally {
      backingUp = false;
      refreshBackupStatus();
    }
  }
  /** 这些图里还有几张没备份成当前渲染版本(0 = 全齐)。分享前用它判齐全。 */
  function missingSnapshotCount(ids: string[]): number {
    return filterSnapshotMismatches(
      collectSnapshotEntries(ids, getFilter()),
      snapshotRenderVersions,
    ).length;
  }

  return { refreshBackupStatus, backupPhotos, missingSnapshotCount };
}
