import { requireRealUser } from '@/lib/auth/require-auth';
import { parseBody } from '@/lib/api/zod-parse';
import { ok } from '@/lib/api/ok';
import { fromException } from '@/lib/api/from-exception';
import { ticketService, ticketUploadSchema } from '@/services/album/ticket-service';

export async function POST(req: Request, ctx: { params: Promise<{ uuid: string }> }) {
  try {
    const user = await requireRealUser(req);
    const { uuid } = await ctx.params;
    const body = await parseBody(ticketUploadSchema, req);
    const data = await ticketService.signTicketUpload(user.id, uuid, body);
    return ok(data);
  } catch (e) {
    return fromException(e);
  }
}
