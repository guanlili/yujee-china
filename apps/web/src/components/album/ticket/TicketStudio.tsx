'use client';

import { useEffect, useRef, useState } from 'react';
import './ticket-studio.css';

type Template = 'concert' | 'polaroid';

interface TicketView {
  id: string;
  template: Template;
  title: string;
  date: string;
  location: string;
  note: string;
  serial: number;
  imageUrl: string;
  createdAt: string;
}

function mulberry32(a: number): () => number {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function barcodeBars(seed: number): number[] {
  const r = mulberry32(seed);
  const bars: number[] = [];
  for (let i = 0; i < 28; i++) {
    bars.push(1 + Math.floor(r() * 3));
    if (r() > 0.6) bars.push(0);
  }
  return bars;
}

function qrMatrix(seed: number, n = 13): boolean[][] {
  const r = mulberry32(seed);
  const g: boolean[][] = [];
  for (let y = 0; y < n; y++) {
    g[y] = [];
    for (let x = 0; x < n; x++) g[y][x] = r() > 0.5;
  }
  const finder = (ox: number, oy: number) => {
    for (let j = 0; j < 7; j++) {
      for (let i = 0; i < 7; i++) {
        const b = i === 0 || i === 6 || j === 0 || j === 6;
        const inner = i >= 2 && i <= 4 && j >= 2 && j <= 4;
        g[oy + j][ox + i] = b || inner;
      }
    }
  };
  finder(0, 0);
  finder(n - 7, 0);
  finder(0, n - 7);
  return g;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
}

function Barcode({ seed }: { seed: number }) {
  return (
    <div className="yt-barcode">
      {barcodeBars(seed).map((w, i) => (
        <i key={i} style={{ width: w === 0 ? 2 : w * 2 }} />
      ))}
    </div>
  );
}

function Qr({ seed }: { seed: number }) {
  const n = 13;
  const cells: { x: number; y: number; on: boolean }[] = [];
  qrMatrix(seed, n).forEach((row, y) =>
    row.forEach((on, x) => cells.push({ x, y, on })),
  );
  return (
    <div className="yt-qr" style={{ width: n * 4 + 6 }}>
      {cells.map((c, i) => (
        <i key={i} className={c.on ? '' : 'off'} />
      ))}
    </div>
  );
}

export function TicketStudio({
  albumId,
  albumTitle,
  createdAt,
  coverImageUrl,
  onClose,
}: {
  albumId: string;
  albumTitle: string;
  createdAt: string;
  coverImageUrl?: string | null;
  onClose: () => void;
}) {
  const [template, setTemplate] = useState<Template>('concert');
  const [title, setTitle] = useState(albumTitle);
  const [date, setDate] = useState(formatDate(createdAt));
  const [location, setLocation] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tickets, setTickets] = useState<TicketView[]>([]);
  const [savedPngUrl, setSavedPngUrl] = useState<string | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);

  const serial = tickets.length + 1;
  const serialText = `NO.${String(serial).padStart(6, '0')}`;

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/v1/albums/${albumId}/tickets`, { cache: 'no-store' });
        const json = await res.json();
        if (alive && json.ok) setTickets(json.data as TicketView[]);
      } catch {
        // 票根夹加载失败不阻塞主流程。
      }
    })();
    return () => {
      alive = false;
    };
  }, [albumId]);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const el = previewRef.current;
      if (!el) throw new Error('preview not ready');
      const { default: html2canvas } = await import('html2canvas-pro');
      const canvas = await html2canvas(el, { scale: 3, backgroundColor: '#f4eee0', useCORS: true });
      const blob: Blob = await new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('render failed'))), 'image/png'),
      );

      const signRes = await fetch(`/api/v1/albums/${albumId}/tickets/upload-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contentType: 'image/png', size: blob.size }),
      });
      const signJson = await signRes.json();
      if (!signRes.ok || !signJson.ok) throw new Error(signJson.error?.message ?? 'sign failed');

      const { putUrl, r2Key } = signJson.data as { putUrl: string; r2Key: string };
      const putRes = await fetch(putUrl, { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: blob });
      if (!putRes.ok) throw new Error(`upload failed (${putRes.status})`);

      const createRes = await fetch(`/api/v1/albums/${albumId}/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ template, title, date, location, note, r2Key }),
      });
      const createJson = await createRes.json();
      if (!createRes.ok || !createJson.ok) throw new Error(createJson.error?.message ?? 'create failed');

      // 重新拉取票根夹,并把下一次预览的编号推进。
      const listRes = await fetch(`/api/v1/albums/${albumId}/tickets`, { cache: 'no-store' });
      const listJson = await listRes.json();
      if (listJson.ok) setTickets(listJson.data as TicketView[]);

      // 生成成功即准备好「保存到相册」的本地图,方便一键存图发朋友圈。
      if (savedPngUrl) URL.revokeObjectURL(savedPngUrl);
      setSavedPngUrl(URL.createObjectURL(blob));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  const photo = coverImageUrl ? (
    <div className="ph-photo" style={{ backgroundImage: `url(${coverImageUrl})` }} />
  ) : (
    <div className="ph">封面照片</div>
  );

  return (
    <div
      className="ticket-studio"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ticket-studio__card">
        <div className="ticket-studio__head">
          <h2>纪念票根</h2>
          <button type="button" className="ticket-studio__close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>

        <div className="ticket-studio__body">
          <div>
            <div className="ts-field">
              <label>模板</label>
              <div className="ts-tpl">
                <button
                  type="button"
                  className={template === 'concert' ? 'active' : ''}
                  onClick={() => setTemplate('concert')}
                >
                  演唱会票根
                </button>
                <button
                  type="button"
                  className={template === 'polaroid' ? 'active' : ''}
                  onClick={() => setTemplate('polaroid')}
                >
                  拍立得
                </button>
              </div>
            </div>
            <div className="ts-field">
              <label>标题</label>
              <input value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="ts-field">
              <label>时间</label>
              <input value={date} onChange={(e) => setDate(e.target.value)} placeholder="2026.08.16" />
            </div>
            <div className="ts-field">
              <label>地点</label>
              <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="地点" />
            </div>
            <div className="ts-field">
              <label>一句备注</label>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="一句话心情" />
            </div>
            <div className="ts-error">{error}</div>
            <button type="button" className="ts-save" disabled={saving} onClick={save}>
              {saving ? '生成中…' : '保存票根'}
            </button>
            {savedPngUrl ? (
              <a className="ts-download" href={savedPngUrl} download={`纪念票根-${title || '票根'}.png`}>
                ↓ 保存到相册
              </a>
            ) : null}
          </div>

          <div className="ts-right">
            <div className="ts-preview-stage">
              {template === 'concert' ? (
                <div ref={previewRef} className="yt-ticket yt-ticket-concert">
                  <div className="yt-concert-main">
                    <div className="yt-concert-photo">{photo}</div>
                    <div className="yt-concert-body">
                      <div className="yt-concert-kicker">MEMORY ALBUM · 记忆相册</div>
                      <div className="yt-concert-title">{title}</div>
                      <div className="yt-concert-meta">
                        <div className="row">
                          <span className="k">时间</span>
                          <span className="v">{date}</span>
                        </div>
                        <div className="row">
                          <span className="k">地点</span>
                          <span className="v">{location || '—'}</span>
                        </div>
                      </div>
                      {note ? <div className="yt-concert-note">“{note}”</div> : null}
                    </div>
                  </div>
                  <div className="yt-concert-sub">
                    <div className="yt-concert-no">{serialText}</div>
                    <div className="yt-concert-price">无价</div>
                    <div className="yt-concert-date">{date}</div>
                    <Qr seed={serial} />
                    <Barcode seed={serial} />
                  </div>
                </div>
              ) : (
                <div ref={previewRef} className="yt-ticket yt-ticket-polaroid">
                  <div className="yt-polaroid-photo">{photo}</div>
                  <div className="yt-polaroid-title">{title}</div>
                  <div className="yt-polaroid-meta">
                    {date}
                    {location ? ` · ${location}` : ''}
                  </div>
                  {note ? <div className="yt-polaroid-note">{note}</div> : null}
                  <div className="yt-polaroid-strip">
                    <div className="yt-concert-no">{serialText}</div>
                    <Barcode seed={serial} />
                  </div>
                </div>
              )}
            </div>

            <div className="ts-album">
              <h3>票根夹（{tickets.length}）</h3>
              {tickets.length === 0 ? (
                <div className="ts-album-empty">还没有票根，点「保存票根」生成第一张</div>
              ) : (
                <div className="ts-album-grid">
                  {tickets.map((t) => (
                    <div key={t.id} className="ts-album-item">
                      <img src={t.imageUrl} alt="" />
                      <b>{t.title}</b>
                      <a className="ts-album-save" href={t.imageUrl} download={`纪念票根-${t.title || '票根'}.png`} target="_blank" rel="noreferrer">
                        存图
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
