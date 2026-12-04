import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from './firebase-admin';
import { postOrderAlert } from './chatAlerts';
import { bringIntoOrderRoom, reviewersWhoSeeEverything } from './saRequestsServer';
import { actorOf, writeChange } from './recordHistory';
import type { Caller } from './partyAccess';
import { orderCommodityItems, orderDisplayNumber } from '@/types/order';
import {
  DAT_POSTS_COLLECTION, EMPTY_DETAILS, MAX_EVENTS, cleanDetails, draftFromOrder, isDatEquipment, isDatPostStatus,
  summaryOf, type DatEvent, type DatPost, type DatPostDetails, type PreviousPost,
} from '@/types/datPost';

/**
 * Server half of the DAT post requests. See src/types/datPost.ts for what
 * one is and why; the routes are /api/orders/{id}/dat-post and
 * /api/dat-posts.
 */

export const datPostRef = (orderId: string) => adminDb.collection(DAT_POSTS_COLLECTION).doc(orderId);

const ms = (v: unknown): number =>
  v && typeof (v as Timestamp).toMillis === 'function' ? (v as Timestamp).toMillis() : typeof v === 'number' ? v : 0;

export function toDatPost(id: string, d: FirebaseFirestore.DocumentData): DatPost {
  return {
    orderId: id,
    orderNumber: String(d.orderNumber ?? ''),
    status: isDatPostStatus(d.status) ? d.status : 'to_post',
    asked: cleanDetails(d.asked ?? EMPTY_DETAILS),
    live: d.live ? cleanDetails(d.live) : null,
    postedTypes: Array.isArray(d.postedTypes) ? d.postedTypes.filter(isDatEquipment) : [],
    note: String(d.note ?? ''),
    infoNote: String(d.infoNote ?? ''),
    requestedByUid: String(d.requestedByUid ?? ''),
    requestedByName: String(d.requestedByName ?? ''),
    requestedAt: ms(d.requestedAt),
    updatedAt: ms(d.updatedAt),
    postedAt: d.postedAt ? ms(d.postedAt) : null,
    closedAt: d.closedAt ? ms(d.closedAt) : null,
    events: (Array.isArray(d.events) ? d.events : []).map((e: Record<string, unknown>): DatEvent => ({
      at: ms(e.at), byName: String(e.byName ?? ''), text: String(e.text ?? ''),
    })),
  };
}

/**
 * A stored order date as YYYY-MM-DD. The order form saves `new Date('2026-12-03')`,
 * which is midnight UTC, so the UTC day is the day that was typed — not the
 * office day, which would be the evening before.
 */
function dayOf(v: unknown): string {
  const t = v as { toDate?: () => Date } | null;
  if (!t || typeof t.toDate !== 'function') return '';
  const d = t.toDate();
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

/** The broker's desk extension, off their own profile (the phone sheet's). */
async function extensionOf(uid: string): Promise<string> {
  const snap = await adminDb.collection('users').doc(uid).get();
  return String(snap.data()?.extension ?? '').trim();
}

/**
 * The caller's own earlier posts, for "Copy from a previous load" and for
 * remembering the Reference ID they use ("JA" rather than "Joe"). One
 * equality query on one field, so no composite index; sorted here.
 */
export async function previousPostsOf(caller: Caller, orderId: string, lane: { o: string; d: string }): Promise<PreviousPost[]> {
  const snap = await adminDb.collection(DAT_POSTS_COLLECTION)
    .where('requestedByUid', '==', caller.uid).limit(20).get();
  const key = (city: string, state: string) => `${city}|${state}`.toLowerCase();
  return snap.docs
    .filter((d) => d.id !== orderId)
    .map((d) => {
      const p = toDatPost(d.id, d.data());
      const a = p.asked;
      return {
        orderId: p.orderId,
        orderNumber: p.orderNumber,
        lane: `${a.originCity}, ${a.originState} → ${a.destCity}, ${a.destState}`,
        at: p.requestedAt,
        sameLane: key(a.originCity, a.originState) === lane.o && key(a.destCity, a.destState) === lane.d,
        details: a,
      };
    })
    .sort((x, y) => Number(y.sameLane) - Number(x.sameLane) || y.at - x.at)
    .slice(0, 8);
}

/** The form's first draft: this load, the caller's extension and their usual Reference ID. */
export async function draftFor(
  caller: Caller,
  order: Record<string, unknown>,
  previous: PreviousPost[],
): Promise<DatPostDetails> {
  const o = order as Record<string, unknown> & { accessorials?: unknown };
  const earliest = dayOf(o.firstAvailablePickup) || dayOf(o.pickupDate);
  const latest = dayOf(o.pickupDateEnd) || dayOf(o.pickupDate);
  // The newest post they sent, not the same-lane one: the Reference ID is
  // the person's habit, not the lane's. Some use their name, some initials,
  // and it is theirs to choose (2026-12-04), so nothing is guessed the first
  // time — the box starts empty and is required.
  const newest = [...previous].sort((a, b) => b.at - a.at)[0];
  return draftFromOrder({
    origin: o.origin as never,
    destination: o.destination as never,
    pickupEarliest: earliest,
    pickupLatest: latest,
    loadType: (o.loadType as string) ?? '',
    transportType: (o.transportType as string) ?? '',
    items: orderCommodityItems(o as never) as never,
    weight: Number(o.weight) || null,
    commodity: (o.commodity as string) ?? '',
    accessorials: Array.isArray(o.accessorials) ? (o.accessorials as string[]) : [],
    carrierPay: Number(o.carrierPay) || null,
    extension: await extensionOf(caller.uid),
    referenceId: newest?.details.referenceId ?? '',
  });
}

/**
 * Saves one step of a post — the record, the `datPost` tag on the order, and
 * the order's change-log entry in one batch — then the line in the load's
 * room, best-effort like every room line: what it announces is on record
 * whether or not the chat took it.
 *
 * `tellDispatch` brings admin and dispatch into the room first, so a request
 * reaches their chat inbox unread with the desktop alert, the way an SA
 * request does. Their own answers only need the line: whoever asked is
 * already in the room from asking.
 */
export async function saveDatStep(args: {
  caller: Caller;
  orderId: string;
  order: Record<string, unknown>;
  next: Omit<DatPost, 'events' | 'orderId'>;
  previousEvents: DatEvent[];
  event: string;
  chatLine: string;
  tellDispatch?: boolean;
}): Promise<DatPost> {
  const { caller, orderId, order, next, previousEvents, event, chatLine, tellDispatch } = args;
  const now = Date.now();
  const events = [...previousEvents, { at: now, byName: caller.displayName, text: event }].slice(-MAX_EVENTS);
  const ts = (n: number | null) => (n ? Timestamp.fromMillis(n) : null);
  const orderRef = adminDb.collection('orders').doc(orderId);

  const batch = adminDb.batch();
  batch.set(datPostRef(orderId), {
    ...next,
    orderNumber: next.orderNumber || orderDisplayNumber(order as never),
    requestedAt: ts(next.requestedAt),
    updatedAt: Timestamp.fromMillis(now),
    postedAt: ts(next.postedAt),
    closedAt: ts(next.closedAt),
    events: events.map((e) => ({ ...e, at: Timestamp.fromMillis(e.at) })),
  });
  // The Orders list's "On DAT" tag. Server-kept and unrecorded in
  // orderWrites / recordHistory: the entry below already says what happened.
  batch.update(orderRef, { datPost: summaryOf(next) });
  writeChange(batch, orderRef, { action: 'event', summary: `DAT: ${event}` }, actorOf(caller));
  await batch.commit();

  if (tellDispatch) {
    const reviewers = await reviewersWhoSeeEverything().catch(() => [] as string[]);
    await bringIntoOrderRoom(orderId, order, [...new Set([...reviewers, caller.uid])], caller.uid).catch(() => {});
  }
  await postOrderAlert(orderId, chatLine).catch(() => {});

  return { ...next, orderId, events, updatedAt: now };
}
