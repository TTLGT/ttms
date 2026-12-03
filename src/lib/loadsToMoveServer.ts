/**
 * The "Loads to move" card's rows, worked out on the server — see
 * src/types/loadsToMove.ts for what each row says and why.
 *
 * Built inside the dashboard summary (lib/orderSummary.ts) rather than behind a
 * route of its own, for cost. A broker's summary already holds every order
 * they can see, so their rows cost no extra order reads at all. Admin, dispatch
 * and finance get counts rather than orders in their summary, so for them this
 * reads the open loads once, capped at MAX_LOADS_TO_MOVE.
 *
 * Beyond the orders it reads, in batches and only for loads at the step that
 * needs them:
 *   - the SA review (`saRequests/{id}`) of a booked load the client has not signed;
 *   - the Dispatch Sheet review (`caRequests/{id}`) of a load waiting on its carrier;
 *   - the driver links of loads at Carrier Signed (one `in` query per 30 loads);
 *   - for the office, the owners' names, through orderOwnerSummaries().
 *
 * Watch the open-order count: the office's reads here grow with it, which is
 * the cost warning in CLAUDE.md made concrete.
 */

import { adminDb } from './firebase-admin';
import { can, canSeeAllOrders } from './accessControl';
import { orderOwnerSummaries } from './orderOwnersServer';
import type { Caller } from './partyAccess';
import {
  clientSignatureSatisfied, displayStatus, orderDeliveries, orderDisplayNumber, orderPickups, STATUS_RANK,
  type Order, type OrderStatus,
} from '@/types/order';
import { REQUEST_COLLECTION } from '@/types/saRequest';
import { DRIVER_LINKS_COLLECTION } from '@/types/driverLink';
import {
  compareMoves, firstStopAt, MAX_LOADS_TO_MOVE, nextMove,
  type LoadToMove, type LoadsToMove, type MoveFacts, type NextMove, type ReviewFact,
} from '@/types/loadsToMove';

type Doc = Record<string, unknown> & { id?: string };

/**
 * Every field nextMove() and the row read. The office's query selects exactly
 * these, so a field missing here reads as absent and the step quietly goes
 * wrong (an invoice that seems never uploaded) — add to it with the function.
 */
export const MOVE_FIELDS = [
  'orderNumber', 'batsId', 'status', 'parentOrderId', 'clientName', 'shipperName',
  'origin', 'destination', 'pickupDate', 'pickupDateEnd', 'deliveryDate', 'deliveryDateEnd',
  'extraPickups', 'extraDeliveries', 'carrierId', 'driverName',
  'shipperSignedAt', 'signatureWaivedAt', 'clientSignatureRecord',
  'podStoragePath', 'invoiceStoragePath', 'paymentMarks', 'complexTerms', 'carrierPayment',
  'updatedAt', 'createdBy', 'assignedTo',
  'assignedToUids', 'assignedToGroupIds', 'assignedToEmails', 'clientOwnerUids', 'clientOwnerGroupIds',
] as const;

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : []);

function millis(v: unknown): number | null {
  const t = v as { toMillis?: () => number } | null | undefined;
  if (typeof t?.toMillis === 'function') return t.toMillis();
  return typeof v === 'number' ? v : null;
}

function place(a: unknown): string {
  const o = (a ?? {}) as { city?: string; state?: string };
  return [o.city, o.state].filter((x) => typeof x === 'string' && x.trim()).join(', ');
}

function reviewFact(d: FirebaseFirestore.DocumentSnapshot): ReviewFact | null {
  if (!d.exists) return null;
  const r = d.data() ?? {};
  return {
    status: r.status,
    reason: r.reason === 'changed' ? 'changed' : 'requested',
    returnReason: typeof r.returnReason === 'string' ? r.returnReason : null,
    sentAt: typeof r.sentAt === 'number' ? r.sentAt : null,
  };
}

/** Which loads' facts are worth a read: the step must be the one that asks. */
function needs(o: Doc): { sa: boolean; ca: boolean; link: boolean } {
  const s = displayStatus(String(o.status) as OrderStatus);
  const clientDone = clientSignatureSatisfied(o as Parameters<typeof clientSignatureSatisfied>[0]);
  return {
    sa:   s === 'booked' && !clientDone,
    ca:   (s === 'shipper_signed' || (s === 'booked' && clientDone)) && typeof o.carrierId === 'string' && o.carrierId !== '',
    link: s === 'carrier_signed',
  };
}

async function gatherFacts(orders: Doc[]): Promise<Map<string, MoveFacts>> {
  const facts = new Map<string, MoveFacts>(orders.map((o) => [String(o.id), {}]));
  const want = orders.map((o) => ({ id: String(o.id), ...needs(o) }));
  const saIds = want.filter((w) => w.sa).map((w) => w.id);
  const caIds = want.filter((w) => w.ca).map((w) => w.id);
  const linkIds = want.filter((w) => w.link).map((w) => w.id);

  const chunks: string[][] = [];
  for (let i = 0; i < linkIds.length; i += 30) chunks.push(linkIds.slice(i, i + 30));

  // getAll refuses an empty list, so neither read is made when nothing asks.
  const [saDocs, caDocs, linkSnaps] = await Promise.all([
    saIds.length ? adminDb.getAll(...saIds.map((id) => adminDb.collection(REQUEST_COLLECTION.client).doc(id))) : Promise.resolve([]),
    caIds.length ? adminDb.getAll(...caIds.map((id) => adminDb.collection(REQUEST_COLLECTION.carrier).doc(id))) : Promise.resolve([]),
    Promise.all(chunks.map((ids) => adminDb.collection(DRIVER_LINKS_COLLECTION).where('orderId', 'in', ids).get())),
  ]);
  for (const d of saDocs) facts.get(d.id)!.sa = reviewFact(d);
  for (const d of caDocs) facts.get(d.id)!.ca = reviewFact(d);

  // A live link counts as sent whether it was emailed, texted or copied by
  // hand: DriverLinkCard offers all three, and only the email is recorded.
  const linked = new Set<string>();
  for (const snap of linkSnaps) for (const d of snap.docs) if (!d.get('revokedAt')) linked.add(String(d.get('orderId')));
  for (const id of linkIds) facts.get(id)!.driverLinkSent = linked.has(id);
  return facts;
}

/** Whether the step on this row is the caller's to do. */
function isForMe(caller: Caller, o: Doc, row: Pick<LoadToMove, 'move'>): boolean {
  const { move } = row;
  if (move.who === 'owner') {
    const uids = [...strings(o.assignedToUids), ...strings(o.clientOwnerUids)];
    const groups = [...strings(o.assignedToGroupIds), ...strings(o.clientOwnerGroupIds)];
    const emails = strings(o.assignedToEmails);
    if (uids.includes(caller.uid)) return true;
    const mine = new Set(strings(caller.profile.groupIds));
    if (groups.some((g) => mine.has(g))) return true;
    return !!caller.email && emails.includes(caller.email.toLowerCase());
  }
  return !!move.perm && can(caller.profile, move.perm);
}

function unowned(o: Doc): boolean {
  return ![o.assignedToUids, o.assignedToGroupIds, o.assignedToEmails, o.clientOwnerUids, o.clientOwnerGroupIds]
    .some((v) => strings(v).length);
}

/**
 * A broker's step on a load nobody owns is nobody's job, so it would wait for
 * ever — the usual state of a BATS import whose rep name matched nobody. Its
 * real next step is an owner, which is whoever may hand loads out. The broker
 * step comes back by itself once somebody owns it.
 */
function ownerFirst(move: NextMove): NextMove {
  return {
    key: 'no-owner', who: 'dispatch', perm: 'ownership.change', spot: 'top', late: move.late,
    action: 'Give this load an owner', why: 'Nobody owns it, so nobody is chasing it',
  };
}

export async function buildLoadsToMove(
  caller: Caller,
  orders: Doc[],
  total: number,
  staleBefore: number,
  now = Date.now(),
): Promise<LoadsToMove> {
  const open = orders.filter((o) =>
    !o.parentOrderId && o.status !== 'completed' && o.status !== 'cancelled' && typeof o.status === 'string');
  const facts = await gatherFacts(open);

  const rows: { row: LoadToMove; doc: Doc }[] = [];
  for (const o of open) {
    const id = String(o.id);
    const order = o as Partial<Order>;
    const step = nextMove(order, facts.get(id), now, staleBefore);
    if (!step) continue;
    const move = step.who === 'owner' && unowned(o) ? ownerFirst(step) : step;
    const status = displayStatus(order.status as OrderStatus);
    const rank = STATUS_RANK[status as Exclude<OrderStatus, 'cancelled'>] ?? 0;
    const pickupAt = firstStopAt(orderPickups(order));
    const deliveryAt = firstStopAt(orderDeliveries(order));
    const due = rank < STATUS_RANK.in_transit
      ? (pickupAt != null ? { kind: 'pickup' as const, at: pickupAt } : null)
      : status === 'in_transit' && deliveryAt != null ? { kind: 'delivery' as const, at: deliveryAt } : null;
    const f = facts.get(id) ?? {};
    const review = move.key.startsWith('client-') ? f.sa : move.key.startsWith('carrier-') ? f.ca : null;
    const row: LoadToMove = {
      id,
      number: orderDisplayNumber(order),
      client: String(o.clientName || o.shipperName || ''),
      lane: [place(o.origin), place(o.destination)].filter(Boolean).join(' → '),
      status,
      move,
      forMe: false,
      owners: [],
      due,
      since: (move.key.endsWith('-sent') && review?.sentAt) || millis(o.updatedAt),
    };
    row.forMe = isForMe(caller, o, row);
    rows.push({ row, doc: o });
  }

  rows.sort((a, b) => compareMoves(a.row, b.row, now));
  const kept = rows.slice(0, MAX_LOADS_TO_MOVE);

  // Names only matter where the caller sees other people's loads; a broker's
  // rows are theirs, and naming them would be a read per colleague for nothing.
  if (canSeeAllOrders(caller.profile) && kept.length) {
    const summaries = await orderOwnerSummaries(kept.map((k) => ({ ...k.doc, id: k.row.id })));
    for (const k of kept) {
      const s = summaries.get(k.row.id);
      if (!s) continue;
      k.row.owners = [...s.people.map((p) => p.name), ...s.groups.map((g) => g.name), ...s.pending, ...s.viaClient];
      if (!k.row.owners.length && s.batsName) k.row.owners = [s.batsName];
    }
  }

  return { items: kept.map((k) => k.row), total: Math.max(total, open.length) };
}
