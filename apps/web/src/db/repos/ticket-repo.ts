import { desc, eq, sql } from 'drizzle-orm';
import { db, type DbOrTx } from '../client';
import { tickets, type NewTicket, type Ticket } from '../schema';

// 写入时不需要调用方给 serial:repo 按相册单调自增分配。
export type NewTicketInput = Omit<NewTicket, 'serial'>;

export const ticketRepo = {
  listByAlbum: async (albumId: string): Promise<Ticket[]> =>
    db
      .select()
      .from(tickets)
      .where(eq(tickets.albumId, albumId))
      .orderBy(desc(tickets.createdAt)),

  // 发生即追加:插入时在**调用方事务内**拿到该相册的下一个 serial(max+1)。
  // 与 album-message 的 seq 同款做法;唯一性不靠索引兜底(单相册并发建票极低),
  // 靠相册行锁(createTicket 侧)串行化。
  create: async (tx: DbOrTx, data: NewTicketInput): Promise<Ticket> => {
    const [{ nextSerial }] = await tx
      .select({
        nextSerial: sql<number>`(coalesce(max(${tickets.serial}), 0) + 1)::int`,
      })
      .from(tickets)
      .where(eq(tickets.albumId, data.albumId));
    const rows = await tx
      .insert(tickets)
      .values({ ...data, serial: Number(nextSerial) })
      .returning();
    return rows[0]!;
  },
};
