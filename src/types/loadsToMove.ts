import { clientSignatureSatisfied, displayStatus, orderDeliveries, orderPickups, STATUS_RANK, type Order, type OrderStatus } from './order';
import { officeDay } from './fmcsa';
import { paymentsMissing } from './orderPayment';
import type { Permission } from './permission';
import type { SaRequestStatus } from './saRequest';

/**
 * "Loads to move" — the dashboard card that tells each person what every open
 * load needs next, and whose turn it is (2026-12-03).
 *
 * Asked for as "the broker follows through to changing the status until the
 * end". The order page already had this for one load at a time
 * (`orderNextSteps()` in src/components/orders/orderNextSteps.ts), but nothing
 * put the book in front of anybody: the dashboard's old alerts only woke up in
 * the 48 hours before a pickup, so a load could sit at Booked, Client Signed or
 * Delivered for weeks without anything on the home page saying so.
 *
 * Pure, like orderNextSteps(): the order plus three facts that live in other
 * documents (the two reviews and whether the driver's link went out), passed
 * in by src/lib/loadsToMoveServer.ts. Deliberately narrower than the order
 * page's card — it does not read the client, the carrier's FMCSA answer or the
 * readiness list, because that would be several reads per row on every
 * dashboard visit. Blank paperwork fields still show where they always did, on
 * the load, and a row opens it. It never blocks anything: the send routes and
 * updateOrderAsCaller() keep every guard.
 *
 * The date rule is the same as orderNextSteps(): a stop is late once its last
 * day (office time) has gone by and the status has not passed it.
 */

/** Whose turn it is. `owner` is the broker on the load; the rest are named on the row. */
export type MoveWaiter = 'owner' | 'dispatch' | 'finance' | 'client' | 'carrier' | 'driver';

/**
 * Where on the order the work is done. Each is an anchor or tab the order page
 * already answers: `#sa-review` / `#ca-review` open the review panels,
 * `#carrier` / `#route` / `#payments` scroll to their cards.
 */
export type MoveSpot = 'top' | 'sa-review' | 'ca-review' | 'client-confirmation' | 'carrier' | 'route' | 'documents' | 'payments';

export interface NextMove {
  /** Stable per kind of step, for keys and Spanish. */
  key: string;
  /** The job, as a short instruction. Fixed wording, so it has Spanish. */
  action: string;
  /** One sentence of why. Fixed wording too; numbers are drawn beside it. */
  why: string;
  who: MoveWaiter;
  /**
   * For `dispatch` and `finance`, the permission that makes it somebody's job
   * — the same one their own screen checks. Owners are worked out from the
   * load's owner fields instead.
   */
  perm?: Permission;
  spot: MoveSpot;
  /** A status the row may move the load to directly. Only steps with no paperwork behind them. */
  advanceTo?: OrderStatus;
  /** A date has gone by. Sorted first and drawn red. */
  late?: boolean;
  /** Typed by a person (a reviewer's reason for sending back). Shown as written, never translated. */
  note?: string;
}

/** What one review document says, reduced to what the card needs. */
export interface ReviewFact {
  status: SaRequestStatus;
  reason?: 'requested' | 'changed';
  returnReason?: string | null;
  sentAt?: number | null;
}

export interface MoveFacts {
  sa?: ReviewFact | null;
  ca?: ReviewFact | null;
  /**
   * Whether the driver's link has been sent. `undefined` means not asked (the
   * load is not at Carrier Signed), which reads as "nothing to say".
   */
  driverLinkSent?: boolean;
}

/** One row of the card, as the API sends it. Dates are epoch ms. */
export interface LoadToMove {
  id: string;
  number: string;
  client: string;
  lane: string;
  status: OrderStatus;
  move: NextMove;
  /** This is the caller's job now — "Needs me". */
  forMe: boolean;
  /** Owners' names, for the office's view of somebody else's load. Empty for nobody. */
  owners: string[];
  /** The next date that matters: pickup before In Transit, delivery after. */
  due: { kind: 'pickup' | 'delivery'; at: number } | null;
  /** When the current wait began (the review sent, the link sent), else the last change. */
  since: number | null;
}

export interface LoadsToMove {
  items: LoadToMove[];
  /** Open loads the caller can see. Larger than `items.length` when the list was capped. */
  total: number;
}

/** How many rows one dashboard load carries at most — the Orders screen's view bound. */
export const MAX_LOADS_TO_MOVE = 200;

function millis(v: unknown): number | null {
  if (!v) return null;
  if (typeof v === 'number') return v;
  if (v instanceof Date) return v.getTime();
  const o = v as { toMillis?: () => number; _seconds?: number; seconds?: number };
  if (typeof o.toMillis === 'function') return o.toMillis();
  const s = typeof o._seconds === 'number' ? o._seconds : typeof o.seconds === 'number' ? o.seconds : null;
  return s == null ? null : s * 1000;
}

/** The last office day a stop covers. Forms store noon, so office time never slips a day. */
function lastDay(stop: { date?: unknown; dateEnd?: unknown }): string | null {
  const ms = millis(stop.dateEnd) ?? millis(stop.date);
  return ms == null ? null : officeDay(ms);
}

/** The first stop's date, for "Pickup in 18h". */
export function firstStopAt(stops: { date?: unknown }[]): number | null {
  for (const s of stops) { const ms = millis(s.date); if (ms != null) return ms; }
  return null;
}

/**
 * The review step for one agreement, or null when there is no review to
 * speak of (none asked for yet, or finished and signed).
 */
function reviewStep(party: 'client' | 'carrier', r: ReviewFact | null | undefined): NextMove | null {
  const sa = party === 'client';
  const panel: MoveSpot = sa ? 'sa-review' : 'ca-review';
  if (!r) return null;
  if (r.status === 'returned') {
    return {
      key: `${party}-returned`, who: 'owner', spot: panel,
      action: sa ? 'Fix the SA and request it again' : 'Fix the Dispatch Sheet and request it again',
      why: 'Dispatch sent it back. Open the review for the list of what to fix',
      note: r.returnReason?.trim() || undefined,
    };
  }
  if (r.status === 'open') {
    const changed = r.reason === 'changed';
    return {
      key: `${party}-review${changed ? '-changed' : ''}`, who: 'dispatch', perm: 'orders.sendAgreement', spot: panel,
      action: sa
        ? (changed ? 'Review the changed SA and send it again' : 'Review the SA and send it')
        : (changed ? 'Review the changed Dispatch Sheet and send it again' : 'Review the Dispatch Sheet and send it'),
      why: changed ? 'The load changed after it went out, so the link is on hold' : 'The broker asked for it',
    };
  }
  // sent, or done (the reviewer closed it after sending): the signer's turn.
  return {
    key: `${party}-sent`, who: sa ? 'client' : 'carrier', spot: sa ? 'client-confirmation' : 'carrier',
    action: sa ? 'Waiting on the client to sign the SA' : 'Waiting on the carrier to sign the Dispatch Sheet',
    why: 'Sent for e-signature',
  };
}

export function nextMove(order: Partial<Order>, facts: MoveFacts = {}, now = Date.now(), staleBefore = 0): NextMove | null {
  if (!order.status || order.status === 'cancelled' || order.status === 'completed') return null;
  const status = displayStatus(order.status);
  const rank = STATUS_RANK[status as Exclude<OrderStatus, 'cancelled'>] ?? 0;
  const today = officeDay(now);
  const passed = (stops: { date?: unknown; dateEnd?: unknown }[]) =>
    stops.some((s) => { const d = lastDay(s); return d !== null && d < today; });
  const pickupLate = rank < STATUS_RANK.in_transit && passed(orderPickups(order));
  const deliveryLate = rank < STATUS_RANK.delivered && passed(orderDeliveries(order));

  // Late dates first: whatever else is outstanding, the load is behind.
  if (status === 'in_transit' && deliveryLate) {
    return {
      key: 'delivery-late', who: 'owner', spot: 'top', advanceTo: 'delivered', late: true,
      action: 'Past the delivery date',
      why: 'Check in with the driver. If it was delivered, move it to Delivered',
    };
  }
  if (status === 'carrier_signed' && pickupLate) {
    return {
      key: 'pickup-late-signed', who: 'owner', spot: 'top', advanceTo: 'in_transit', late: true,
      action: 'Past the pickup date',
      why: 'Check with the driver. If it was picked up, move it to In Transit',
    };
  }
  if (rank < STATUS_RANK.carrier_signed && pickupLate) {
    return {
      key: 'pickup-late', who: 'owner', spot: 'route', late: true,
      action: 'The pickup date has passed',
      why: 'Put in the new dates. The SA and Dispatch Sheet will need sending again',
    };
  }

  if (status === 'quote') {
    const updated = millis(order.updatedAt) ?? 0;
    return updated > 0 && updated <= staleBefore
      ? { key: 'quote-stale', who: 'owner', spot: 'top', action: 'Follow up on the quote', why: 'No change for a while. Ask the client, then request the SA' }
      : { key: 'quote', who: 'owner', spot: 'top', action: 'Request the SA once the client says yes', why: 'Still a quote' };
  }

  // The client's side. A waiver or a recorded signature counts, exactly as it
  // does for sending the Dispatch Sheet, so a waived load moves on to the carrier.
  const clientDone = clientSignatureSatisfied(order as Parameters<typeof clientSignatureSatisfied>[0]);
  if (status === 'booked' && !clientDone) {
    return reviewStep('client', facts.sa) ?? {
      key: 'request-sa', who: 'owner', spot: 'top',
      action: 'Request the SA', why: 'Dispatch reviews it, then sends it to the client',
    };
  }

  if (status === 'booked' || status === 'shipper_signed') {
    if (!order.carrierId) {
      return {
        key: 'find-carrier', who: 'owner', spot: 'carrier',
        action: 'Find a carrier', why: 'The client side is done. There is no carrier on the load yet',
      };
    }
    return reviewStep('carrier', facts.ca) ?? {
      key: 'request-ca', who: 'owner', spot: 'carrier',
      action: 'Request the Rate Con', why: 'Dispatch reviews the Dispatch Sheet, then sends it to the carrier',
    };
  }

  if (status === 'carrier_signed') {
    if (facts.driverLinkSent === false) {
      return {
        key: 'driver-link', who: 'owner', spot: 'carrier',
        action: String(order.driverName ?? '').trim() ? 'Send the driver their trip link' : 'Add the driver, then send their trip link',
        why: 'Both sides have signed. The driver reports pickup and delivery from the link',
      };
    }
    return {
      key: 'await-pickup', who: 'driver', spot: 'carrier',
      action: 'Waiting on the driver to pick up', why: 'The driver taps Picked up on their link',
    };
  }

  if (status === 'in_transit') {
    return { key: 'on-road', who: 'driver', spot: 'top', action: 'On the road', why: 'Waiting on the driver to deliver' };
  }

  // Delivered: the paperwork, then the money, then Completed.
  if (!order.podStoragePath) {
    return { key: 'pod', who: 'owner', spot: 'documents', action: 'Get the POD', why: 'Delivered. No proof of delivery on the load yet' };
  }
  if (!order.invoiceStoragePath) {
    return {
      key: 'invoice', who: 'finance', perm: 'orders.invoice', spot: 'documents',
      action: 'Upload the invoice', why: 'The POD is in. The client is invoiced next',
    };
  }
  if (paymentsMissing(order).length) {
    return {
      key: 'payments', who: 'finance', perm: 'orders.payments', spot: 'payments',
      action: 'Record the payments', why: 'Completed waits on the client and driver payments being recorded',
    };
  }
  return { key: 'close', who: 'owner', spot: 'top', advanceTo: 'completed', action: 'Close the load', why: 'Paid both ways' };
}

/** The order-page address a row opens, at the place its step is done. */
export function moveHref(orderId: string, spot: MoveSpot): string {
  const base = `/dashboard/orders/${encodeURIComponent(orderId)}`;
  if (spot === 'top') return base;
  if (spot === 'documents') return `${base}?tab=documents`;
  return `${base}#${spot}`;
}

/** Worst first: my jobs, then late, then the nearest date, then the longest wait. */
export function compareMoves(a: LoadToMove, b: LoadToMove, now = Date.now()): number {
  const tier = (x: LoadToMove) => (x.forMe ? 0 : 2) + (x.move.late ? 0 : 1);
  const soon = (x: LoadToMove) => (x.due ? x.due.at - now : Number.MAX_SAFE_INTEGER);
  return tier(a) - tier(b) || soon(a) - soon(b) || (a.since ?? 0) - (b.since ?? 0);
}
