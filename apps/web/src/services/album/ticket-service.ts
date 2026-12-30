import { z } from 'zod';
import { db } from '@/db/client';
import { albumRepo } from '@/db/repos/album-repo';
import { ticketRepo } from '@/db/repos/ticket-repo';
import { collaborationService, resolveRole } from '@/services/collaboration/collaboration-service';
import { COLLAB_ERRORS } from '@/services/collaboration/collaboration-errors';
import { r2 } from '@/lib/r2/r2-client';
import { ERRORS } from '@/lib/api/error-codes';
import type { Ticket } from '@/db/schema';

// 纪念票根(2026-12):相册的另一种输出形态。图片浏览器渲染 → 预签名直传 R2 →
// 建票登记。首版只做中文、不计积分、两个模板。
const TICKET_CONTENT_TYPE = 'image/png';
const TICKET_MAX_BYTES = 5 * 1024 * 1024;
const TICKET_TEMPLATES = ['concert', 'polaroid'] as const;

export type TicketTemplate = (typeof TICKET_TEMPLATES)[number];

export const ticketUploadSchema = z.object({
  contentType: z.literal(TICKET_CONTENT_TYPE),
  size: z.number().int().positive(),
});

export const ticketCreateSchema = z.object({
  template: z.enum(TICKET_TEMPLATES),
  title: z.string().trim().min(1).max(80),
  date: z.string().trim().min(1).max(40),
  location: z.string().trim().max(80),
  note: z.string().trim().max(200),
  r2Key: z.string().min(1),
});

// 先提取 albumId 段再比较,不把 albumId 内插进正则(路径参数可能含正则元字符)。
const TICKET_R2KEY = /^tickets\/([^/]+)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$/;

export interface TicketView {
  id: string;
  template: TicketTemplate;
  title: string;
  date: string;
  location: string;
  note: string;
  serial: number;
  imageUrl: string;
  createdAt: Date;
}

function toView(t: Ticket): TicketView {
  return {
    id: t.id,
    template: t.template,
    title: t.title,
    date: t.date,
    location: t.location,
    note: t.note,
    serial: t.serial,
    imageUrl: r2.publicUrl(t.imageR2Key),
    createdAt: t.createdAt,
  };
}

export const ticketService = {
  // 与 signPdfUpload 同构:Web 不碰字节,只发预签名 PUT。key 归 album 命名空间,
  // 每次带独立 uuid,不互相覆盖。
  async signTicketUpload(
    userId: string,
    albumId: string,
    input: { contentType: string; size: number },
  ): Promise<{ putUrl: string; r2Key: string; publicUrl: string }> {
    const parsed = ticketUploadSchema.safeParse(input);
    if (!parsed.success) throw ERRORS.VALIDATION_FAILED('invalid ticket upload request');
    if (parsed.data.size > TICKET_MAX_BYTES) {
      throw ERRORS.VALIDATION_FAILED('ticket image must be <= 5MB');
    }
    await collaborationService.requireAccess(userId, albumId);
    const r2Key = `tickets/${albumId}/${crypto.randomUUID()}.png`;
    const putUrl = await r2.signPutUrl(r2Key, TICKET_CONTENT_TYPE, 300);
    return { putUrl, r2Key, publicUrl: r2.publicUrl(r2Key) };
  },

  // 浏览器直传完成后登记。r2Key 必须是 signTicketUpload 发给本相册的 key,
  // 伪造其它相册的 key 会被拒。写路径在相册行锁内 resolveRole(与 CLAUDE.md 约定一致)。
  async createTicket(
    userId: string,
    albumId: string,
    input: {
      template: string;
      title: string;
      date: string;
      location: string;
      note: string;
      r2Key: string;
    },
  ): Promise<TicketView> {
    const parsed = ticketCreateSchema.safeParse(input);
    if (!parsed.success) throw ERRORS.VALIDATION_FAILED('invalid ticket payload');
    const { template, title, date, location, note, r2Key } = parsed.data;

    const m = TICKET_R2KEY.exec(r2Key);
    if (!m || m[1] !== albumId) throw ERRORS.VALIDATION_FAILED('r2Key does not match album');

    return db.transaction(async (tx) => {
      const album = await albumRepo.findByIdForUpdate(tx, albumId);
      if (!album) throw ERRORS.ALBUM_NOT_FOUND();
      const role = await resolveRole(album, userId, tx);
      if (!role) throw COLLAB_ERRORS.ALBUM_ACCESS_DENIED();

      const ticket = await ticketRepo.create(tx, {
        albumId,
        userId,
        template,
        title,
        date,
        location,
        note,
        imageR2Key: r2Key,
      });
      return toView(ticket);
    });
  },

  async listTickets(userId: string, albumId: string): Promise<TicketView[]> {
    await collaborationService.requireAccess(userId, albumId);
    const rows = await ticketRepo.listByAlbum(albumId);
    return rows.map(toView);
  },
};
