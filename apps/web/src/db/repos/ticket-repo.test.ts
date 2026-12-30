import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { db } from '../client';
import { albums } from '../schema';
import { ticketRepo } from './ticket-repo';
import { cleanupUser, isDbReachable, makeAlbum, makeUser } from './__test__/setup';

function ticket(albumId: string, userId: string, title: string) {
  return {
    albumId,
    userId,
    template: 'concert' as const,
    title,
    date: '2026.08.16',
    location: '北京',
    note: '',
    imageR2Key: `tickets/${albumId}/00000000-0000-4000-8000-000000000000.png`,
  };
}

test('ticketRepo: serial 按相册单调自增 + listByAlbum 倒序', async (t) => {
  if (!(await isDbReachable())) {
    t.skip('DATABASE_URL is not reachable; skipping');
    return;
  }
  const user = await makeUser('ticket-repo');
  try {
    const album = await makeAlbum(user.id);

    const a = await ticketRepo.create(db, ticket(album.id, user.id, '第一张'));
    const b = await ticketRepo.create(db, ticket(album.id, user.id, '第二张'));

    assert.equal(a.serial, 1);
    assert.equal(b.serial, 2);

    const list = await ticketRepo.listByAlbum(album.id);
    assert.equal(list.length, 2);
    // 倒序:最新的(第二张)在前。
    assert.equal(list[0].title, '第二张');
  } finally {
    await cleanupUser(user.id);
  }
});

test('ticketRepo: 相册删除级联清理票根', async (t) => {
  if (!(await isDbReachable())) {
    t.skip('DATABASE_URL is not reachable; skipping');
    return;
  }
  const user = await makeUser('ticket-cascade');
  try {
    const album = await makeAlbum(user.id);
    await ticketRepo.create(db, ticket(album.id, user.id, '要级联删的票'));

    // 删除相册:FK ON DELETE CASCADE 应把票根一并清掉。
    await db.delete(albums).where(eq(albums.id, album.id));

    assert.equal((await ticketRepo.listByAlbum(album.id)).length, 0);
  } finally {
    await cleanupUser(user.id);
  }
});
