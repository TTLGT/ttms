import { NextRequest, NextResponse } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb, AdminAuthError } from '@/lib/firebase-admin';
import { can } from '@/lib/accessControl';
import { requireCaller } from '@/lib/partyAccess';
import { toDatPost } from '@/lib/datPostsServer';
import { officeDay } from '@/types/fmcsa';
import { DAT_POSTS_COLLECTION, dispatchTodo, isCovered, pickupPassed, type DatPost, type DatPostRow } from '@/types/datPost';

/**
 * The DAT posts block on Approvals.
 *
 * Admin and dispatch (`orders.sendAgreement`) get every post still open —
 * whatever its age, since a post forgotten on DAT is the thing this exists to
 * prevent — plus those closed in the last fortnight, so each can see what the
 * others did. Anybody else gets the posts they asked for, for "Your
 * requests". Each is one-field queries, so no composite index.
 *
 * "Covered" (a carrier on the load, or the load ended) is read off the order
 * here rather than stored, so the queue can never miss a load that was
 * covered by some route that does not know about DAT. That is one order read
 * per open post — the open posts, not the open book.
 */
export async function GET(req: NextRequest) {
  try {
    const caller = await requireCaller(req);
    const dispatch = can(caller.profile, 'orders.sendAgreement');
    const col = adminDb.collection(DAT_POSTS_COLLECTION);
    const docs = dispatch
      ? (await Promise.all([
          col.where('status', 'in', ['to_post', 'posted', 'to_update', 'needs_info', 'to_remove']).get(),
          col.where('closedAt', '>=', Timestamp.fromMillis(Date.now() - 14 * 24 * 60 * 60 * 1000)).get(),
        ])).flatMap((s) => s.docs)
      : (await col.where('requestedByUid', '==', caller.uid).limit(100).get()).docs;

    const byId = new Map<string, DatPost>();
    for (const d of docs) byId.set(d.id, toDatPost(d.id, d.data()));
    const posts = [...byId.values()];

    const open = posts.filter((p) => p.status !== 'removed');
    const orders = open.length
      ? await adminDb.getAll(...open.map((p) => adminDb.collection('orders').doc(p.orderId)), { fieldMask: ['carrierId', 'carrierName', 'status'] })
      : [];
    const orderOf = new Map(orders.map((s) => [s.id, s.data() ?? null]));

    const today = officeDay();
    const rank = { remove: 0, post: 1, update: 2 } as const;
    const rows: DatPostRow[] = posts.map((post) => {
      const o = orderOf.get(post.orderId);
      const covered = post.status !== 'removed' && isCovered(o);
      return {
        post,
        covered,
        todo: dispatchTodo(post, covered),
        pickupPassed: post.status !== 'removed' && pickupPassed(post.asked, today),
        carrierName: String(o?.carrierName ?? ''),
      };
    }).sort((a, b) =>
      (a.todo ? rank[a.todo] : 9) - (b.todo ? rank[b.todo] : 9)
      || Number(a.post.status === 'removed') - Number(b.post.status === 'removed')
      || b.post.updatedAt - a.post.updatedAt);

    return NextResponse.json({ rows, isDispatch: dispatch });
  } catch (e) {
    if (e instanceof AdminAuthError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
