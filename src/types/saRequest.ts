/**
 * A broker asking dispatch to send the Shipper Agreement (the client's load
 * confirmation — see send-shipper-agreement) for a quote the client accepted.
 *
 * ## Why it is a request and not a button
 *
 * The step after a quote used to be a button reading "→ Booked", which read
 * like it booked something and did nothing but change a word. What actually
 * happens next is that dispatch checks the order and the carrier and sends the
 * SA — so that is what the button now starts. The order still moves to the
 * stored status `booked` (renaming a stored status is a migration); what
 * changed is what pressing it means.
 *
 * ## Shape
 *
 * One document per order, `saRequests/{orderId}`: the current round. Asking
 * again after dispatch sent it back overwrites it, and the story of earlier
 * rounds is on the order's change log and in its discussion room. The id being
 * the order's is what makes "only one open request per load" free.
 *
 * Who works it: anybody holding `orders.sendAgreement` (admin and dispatch by
 * default), all of them at once — whoever gets there first. Each of them sees
 * the others' ticks and, at the end, who marked it done.
 *
 * Closed to the client SDK; read and written through /api/sa-requests and
 * /api/orders/{id}/sa-request.
 *
 * ## The carrier's review
 *
 * The Carrier Agreement (rate confirmation) has the same review, in
 * `caRequests/{orderId}`: a broker presses Request Carrier Agreement once a
 * carrier is on the load, dispatch works a carrier-focused checklist
 * (CA_REVIEW_CHECKS) and sends it from the review, and the round is kept in
 * the verification record the same way. Every function here takes the
 * `party` it is for. Unlike the SA, asking for it does not move the order's
 * status, and it cannot be sent until the client has signed or a waiver is on
 * file.
 */

import { MIN_OPERATING_MONTHS, isNewCarrier, officeDay, type OperatingSince } from './fmcsa';
import { dockEndProblem, hasVehicleDetails, orderAccessorials, type Accessorial, type CommodityItem, type ServiceArranger } from './order';
import type { PhoneRegion } from '@/lib/phone';
import type { FmcsaConcern } from './fmcsa';
import { readinessOf, type ReadinessItem } from './orderReadiness';
import { samsungModelName } from './samsungModels';

export const SA_REQUESTS_COLLECTION = 'saRequests';

/**
 * Whose agreement a review is for. The same request, review, send and record
 * run for both — `client` is the Shipper Agreement (load confirmation),
 * `carrier` the Carrier Agreement (rate confirmation) — each in its own
 * collection with its own checklist. A load has at most one of each open.
 */
export type AgreementParty = 'client' | 'carrier';

export const REQUEST_COLLECTION: Record<AgreementParty, string> = {
  client:  SA_REQUESTS_COLLECTION,
  carrier: 'caRequests',
};

/** What the agreement is called on screen, in emails and in the record. */
export const AGREEMENT_NAME: Record<AgreementParty, string> = {
  client:  'Shipper Agreement',
  carrier: 'Dispatch Sheet',
};

/**
 * What the agreement is called on the order screens: written out, with the
 * abbreviation people say beside it (2026-10-13 — staff asked for "SA" never
 * to stand alone there). AGREEMENT_NAME above stays the plain name, because
 * it goes into emails, chat lines and the record.
 *
 * The carrier's was the "Carrier Agreement (CA/RateCon)" until 2026-10-13,
 * when it was renamed the Dispatch Sheet everywhere a person reads it. Only
 * the words changed: the stored `carrier_agreement` token type, the
 * `signed_ca` file role and `caRequests` are live data and keep their names.
 */
export const AGREEMENT_LABEL: Record<AgreementParty, string> = {
  client:  'Shipper Agreement (SA)',
  carrier: 'Dispatch Sheet',
};

/**
 * The short name, for buttons and the versions list — where a written-out
 * name like "Request Shipper Agreement (SA)" was too long to sit on one line.
 * The heading or text beside every such button spells the name out.
 *
 * The carrier's stays "Rate Con" after the Dispatch Sheet rename: staff asked
 * to keep the word they say on the buttons they press (2026-10-13). It is our
 * word, so it never goes into anything the carrier receives.
 */
export const AGREEMENT_BUTTON: Record<AgreementParty, string> = {
  client:  'SA',
  carrier: 'Rate Con',
};

export function isAgreementParty(value: unknown): value is AgreementParty {
  return value === 'client' || value === 'carrier';
}

/**
 * - `open`     — waiting for dispatch to review and send.
 * - `sent`     — the SA has been emailed to the client; waiting to be marked done.
 * - `done`     — reviewed, sent, and closed by somebody, who is named.
 * - `returned` — dispatch sent it back to the broker with a reason.
 */
export type SaRequestStatus = 'open' | 'sent' | 'done' | 'returned';

export const SA_STATUS_LABEL: Record<SaRequestStatus, string> = {
  open:     'Waiting for review',
  sent:     'Sent — mark done',
  done:     'Done',
  returned: 'Sent back to broker',
};

/** One tick on the review list: who ticked it and when (epoch ms). */
export interface SaCheckMark {
  byUid: string;
  byName: string;
  at: number;
}

export interface SaRequest {
  /** Whose agreement. Absent on requests stored before carrier reviews existed, which are all `client`. */
  party: AgreementParty;
  orderId: string;
  orderNumber: string;
  clientName: string;
  /** The carrier, on a Carrier Agreement request. */
  carrierName: string;
  /**
   * Opened by admin or dispatch themselves — "Send for Client Signature" on
   * Client Confirmation — rather than asked for by the broker (2026-11-12).
   * Absent (false) on every request before that.
   */
  byReviewer: boolean;
  status: SaRequestStatus;
  note: string;
  requestedByUid: string;
  requestedByName: string;
  requestedAt: number;
  /** Review ticks by key. A key that is absent is unticked. */
  checks: Record<string, SaCheckMark>;
  sentAt: number | null;
  sentByName: string | null;
  sentTo: string | null;
  doneAt: number | null;
  doneByName: string | null;
  returnedAt: number | null;
  returnedByName: string | null;
  returnReason: string | null;
  /**
   * The double-check items the reviewer marked as wrong when sending it back
   * — the parts no computer can see ("the contact is the wrong person").
   * Listed to the broker beside what TTMS finds missing; see saFixList().
   */
  returnedChecks: string[];
  /**
   * Why the round was opened. `requested` is a broker pressing Request SA;
   * `changed` is TTMS reopening it because the order changed after the SA was
   * sent, which holds the client's link until it is sent again — see
   * src/lib/clientAgreements.ts. The person named as requester is whoever
   * made the change, and the note is TTMS's own wording, not theirs.
   */
  reason: 'requested' | 'changed';
  /**
   * Extra addresses the SA email is copied to — the client's AP desk, a
   * second contact — added by dispatch on the review. Copied, never sent to
   * instead: the client contact stays the one asked to sign. Everybody on
   * this list receives the client's rate, so it is set only by a reviewer and
   * every send names who it was copied to. Carried into the next round
   * unless the client changes.
   */
  ccEmails: string[];
  /** Who the last send was copied to. */
  sentCc: string[];
}

/**
 * Stored on the request beside the fields above, so that copying the request
 * into its round (see SaRound) is a whole copy:
 *
 * - `roundId`    — the round's id. Absent on requests from before rounds were kept.
 * - `saVersion`  — the SA version this round sent.
 * - `dispatched` — the review facts at the first send.
 * - `sends`      — every email this round made.
 */
export const SA_ROUNDS_SUBCOLLECTION = 'rounds';

/** Most addresses one SA is copied to. Enough for a team; not a mailing list. */
export const MAX_SA_CC = 5;

const SA_CC_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isCcEmail(value: string): boolean {
  return value.length <= 254 && SA_CC_RE.test(value);
}

/**
 * A CC list as it may be stored: trimmed, lower-cased, valid, de-duplicated,
 * capped. Anything else in the input is dropped rather than refused, because
 * this also cleans what is read back from a document.
 */
export function cleanCcList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const v of value) {
    const e = typeof v === 'string' ? v.trim().toLowerCase() : '';
    if (e && isCcEmail(e) && !out.includes(e)) out.push(e);
  }
  return out.slice(0, MAX_SA_CC);
}

/**
 * What dispatch confirms by hand before sending. The parts a computer can
 * check — a field being filled in, a certificate's date, FMCSA's answer — are
 * shown beside these as facts; these are the parts that need a person on the
 * phone or reading a screen.
 *
 * Two lists, one per agreement. The Shipper Agreement review is about the
 * client: who signs, what they pay, where and what the freight is. The
 * Carrier Agreement review is about the carrier: that they are who they say
 * (an active authority, a phone that matches FMCSA's — the two a
 * double-brokered load gets past), insured, established, and that the truck
 * and driver turning up are the ones on file. The carrier items lived on the
 * SA review until 2026-10-09; ticks made there are still shown on those
 * rounds in the verification record.
 *
 * Keys are stored in `checks`. Renaming one drops everybody's tick on it.
 */
export interface SaReviewCheck {
  key: string;
  label: string;
  detail: string;
}

export const SA_REVIEW_CHECKS: SaReviewCheck[] = [
  { key: 'client', label: 'Client and contact are right',
    detail: 'The Shipper Agreement (SA) goes to the email address shown. A wrong one sends our client’s rate to a stranger.' },
  { key: 'lane', label: 'Addresses, dates and hours confirmed',
    detail: 'Every pickup and delivery, including appointment windows and any extra stops.' },
  { key: 'freight', label: 'Freight matches the truck',
    detail: 'Description, dimensions and weight fit the equipment, and nothing needs a permit nobody has arranged.' },
  { key: 'accessorials', label: 'Accessorials arranged',
    detail: 'Ramps, a winch, a liftgate, tarps, straps or chains, a pilot car — whatever this freight needs to load and unload is on the truck and priced in.' },
  { key: 'terms', label: 'Payment terms agreed',
    detail: 'The client payment method is set in Price and Terms, and it is how and when the client agreed to pay.' },
  { key: 'dock', label: 'Loading and unloading assistance set',
    detail: 'Who loads at pickup and who unloads at delivery — the driver, the shipper or consignee, or a 3rd party and who hires it — with the conditions at each end.' },
];

export const CA_REVIEW_CHECKS: SaReviewCheck[] = [
  { key: 'carrierContact', label: 'Carrier email is the dispatcher who signs',
    detail: 'The agreement goes to the address shown. It carries our carrier pay, so it must reach the carrier, not a load board or a stranger.' },
  { key: 'carrierPay', label: 'Carrier pay is what the carrier agreed',
    detail: 'Check it against the call or the email where they accepted the load, including any detention or layover terms.' },
  { key: 'carrierAuthority', label: 'Carrier authority active on FMCSA',
    detail: 'Run the FMCSA check on the carrier if the last one is more than a day old.' },
  { key: 'carrierInsurance', label: 'Carrier insurance on file and in date',
    detail: 'The certificate covers the pickup date and the cargo value.' },
  { key: 'carrierIdentity', label: 'Carrier contact matches FMCSA',
    detail: 'Call the number FMCSA lists, not the one in the email. This is how a double broker is caught.' },
  { key: 'carrierAge', label: `Carrier operating for ${MIN_OPERATING_MONTHS} months or more`,
    detail: 'From the date FMCSA granted its authority, shown on the left. If TTMS has no date, look the carrier up on SAFER.' },
  { key: 'equipment', label: 'Equipment fits the freight',
    detail: 'Trailer type, deck length and legal weight suit what is being moved, with the ramps, winch, tarps or straps it needs.' },
  { key: 'carrierLane', label: 'Pickup and delivery details given to the carrier',
    detail: 'Every address, appointment window, pickup number and contact the driver will need, on every stop.' },
  { key: 'driver', label: 'Driver name and phone confirmed',
    detail: 'With the carrier’s dispatcher, before the driver is named on any paperwork.' },
  { key: 'driverLicense', label: 'Driver’s license on file',
    detail: 'A copy uploaded on this load or on the driver’s record, in date, with the same name as the driver.' },
  { key: 'truckPhotos', label: 'Pictures of the driver’s truck on file',
    detail: 'In Pictures on this load, as “Truck”: truck and trailer, with the plate and the DOT number on the door readable.' },
  { key: 'carrierPayment', label: 'Carrier set up to be paid',
    detail: 'W-9 and how they are paid — factoring company or bank details — on file before they haul, not after.' },
];

/**
 * Items taken off the SA review, kept only so the verification record of an
 * earlier round still says who ticked them. Never asked again, never counted.
 *
 * `rate` went on 2026-11-12: the Total Tariff is the broker's to set, and
 * dispatch has no way to check it against a conversation they were not in —
 * so the tick confirmed nothing. The client confirms it by signing the SA.
 */
export const RETIRED_SA_CHECKS: SaReviewCheck[] = [
  { key: 'rate', label: 'Total Tariff is what the client accepted',
    detail: 'Check it against the quote or the email where they said yes.' },
];

export function reviewChecks(party: AgreementParty): SaReviewCheck[] {
  return party === 'carrier' ? CA_REVIEW_CHECKS : SA_REVIEW_CHECKS;
}

/**
 * What TTMS can tell about the three items a file answers — the license, the
 * truck pictures, the carrier's age — worked out on the server by
 * `saGateFactsFor()`.
 */
export interface SaGateFacts {
  licenseOnFile: boolean;
  /** Epoch ms, or null when no expiry is recorded. */
  licenseExpiration: number | null;
  truckPhotos: number;
  operatingSince: OperatingSince | null;
  /**
   * The client payment method's name on the order, '' when none is set. The
   * payment-terms tick is refused without one (2026-11-12): a tick saying the
   * terms were agreed on a load with no terms on it confirmed nothing.
   * Absent on facts frozen before then, which then refuse nothing.
   */
  clientPayment?: string;
  /** What is still unanswered under Loading and Unloading — dockEndProblem() for each end. */
  dockProblems?: string[];
}

/** The order fields the accessorials hint reads. */
type HintOrder = { commodities?: unknown; accessorials?: unknown } & Parameters<typeof dockEndProblem>[0];

/**
 * What the freight lines say the truck will need, held against what the
 * order already says — beside the accessorials item. A prompt, never a
 * verdict, and nothing here blocks the tick.
 *
 * Until 2026-11-06 this read the freight lines alone, so a load with Winch
 * and Ramps ticked and both ends answered still said "the truck needs a
 * winch" — the reviewer was told to fix what was already fixed. Now each
 * need is checked against the ticks and the Loading and Unloading answers,
 * and only what is still missing is said; what is covered comes back in
 * `covered`, so the reviewer can see TTMS looked.
 *
 *  - An inoperable vehicle cannot drive on: a winch (or a tow) pulls it,
 *    and each end must say who gets it on and off.
 *  - A running vehicle drives on: ramps on the truck, or each end saying
 *    who loads and unloads it (a dock, a forklift, a crane).
 */
export function accessorialHints(order: HintOrder | null | undefined): { missing: string[]; covered: string[] } {
  const lines = Array.isArray(order?.commodities) ? order!.commodities as CommodityItem[] : [];
  const count = (pred: (c: CommodityItem) => boolean) =>
    lines.filter(pred).reduce((n, c) => n + Math.max(1, Number(c.quantity) || 1), 0);
  const inoperable = count((c) => c.condition === 'inoperable');
  const vehicles = count((c) => hasVehicleDetails(c) && c.condition !== 'inoperable');
  const ticked = new Set<Accessorial>(orderAccessorials(order));
  const endsAnswered = !dockEndProblem(order, 'pickup') && !dockEndProblem(order, 'delivery');
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const missing: string[] = [];
  const covered: string[] = [];

  if (inoperable) {
    const what = `${plural(inoperable, 'inoperable vehicle')}`;
    const pull = ticked.has('winch') ? 'Winch' : ticked.has('towing') ? 'Towing assistance' : '';
    const needs = [
      pull ? '' : 'the truck needs a winch — tick Winch (or Towing assistance)',
      endsAnswered ? '' : 'say who loads it at pickup and unloads it at delivery',
    ].filter(Boolean);
    if (needs.length) missing.push(`${what}: ${needs.join('; ')}.`);
    else covered.push(`${what}: ${pull} ticked, and both ends say who loads and unloads it.`);
  }
  if (vehicles) {
    const what = plural(vehicles, 'vehicle');
    if (ticked.has('ramps')) covered.push(`${what} on board: Ramps ticked.`);
    else if (endsAnswered) covered.push(`${what} on board: both ends say who loads and unloads it.`);
    else missing.push(`${what} on board: tick Ramps, or say who loads and unloads it at both ends.`);
  }
  return { missing, covered };
}

/**
 * Why a review item cannot be ticked yet, or null when it can.
 *
 * For these three a tick saying "yes" against a file that says "no" would be
 * a tick nobody can trust, so the file decides and the tick only confirms a
 * person looked. An unknown carrier age is not refused — that is for the
 * reviewer to settle on SAFER — but a known one under six months is.
 */
export function checkBlockedBy(key: string, f: SaGateFacts | null | undefined, today: string = officeDay()): string | null {
  if (!f) return null;
  if (key === 'driverLicense') {
    if (!f.licenseOnFile) return 'No driver’s license uploaded on this load or the driver’s record.';
    if (f.licenseExpiration !== null && new Date(f.licenseExpiration).toISOString().slice(0, 10) < today) {
      return 'The driver’s license on file has expired.';
    }
  }
  if (key === 'truckPhotos' && f.truckPhotos === 0) {
    return 'No pictures marked “Truck” on this load yet.';
  }
  if (key === 'carrierAge' && isNewCarrier(f.operatingSince, today)) {
    return `This carrier has been operating less than ${MIN_OPERATING_MONTHS} months.`;
  }
  if (key === 'terms' && f.clientPayment === '') {
    return 'No client payment method on the order. Set it in Price and Terms.';
  }
  if (key === 'dock' && f.dockProblems?.length) {
    return f.dockProblems.join(' ');
  }
  return null;
}

/**
 * Where a line on the fix list sends the reader. Resolved to a place on the
 * order by the page (src/components/orders/fixTargets.ts) — this file stays
 * free of anything that knows the order screen's layout.
 */
export type SaFixTarget =
  | { type: 'readiness'; key: string }
  | { type: 'check'; key: string }
  | { type: 'fact'; key: 'clientPayment' | 'accessorials' | 'services' | 'client' };

export interface SaFixItem {
  id: string;
  text: string;
  /** Marked wrong by the reviewer, rather than found by TTMS. */
  flagged: boolean;
  target: SaFixTarget | null;
}

/**
 * Everything wrong with a load's agreement, as one list a broker can work
 * down — what the review shows dispatch, gathered in one place
 * (2026-11-12). Two sources:
 *
 * - **What TTMS finds**, worked out fresh from `review`: a field the
 *   agreement prints that is empty, a tick the files refuse (no payment
 *   method, Loading and Unloading unanswered…), and, on the SA, what the
 *   freight needs that the order does not say and a service with nobody
 *   picked to do it.
 * - **What the reviewer marked wrong** when sending it back
 *   (`returnedChecks`), for the parts no computer can check.
 *
 * Found problems are live — fixing one takes it off the list. Flagged ones
 * stay until the next round, because only a person can say they are fixed.
 * An empty list means the reviewer's note is the whole story.
 */
export function saFixList(party: AgreementParty, review: SaReview, flagged: string[] = []): SaFixItem[] {
  const out: SaFixItem[] = [];
  const blockedKeys = new Set<string>();
  const missing = party === 'client' ? readinessOf(review.readiness, 'sa').missing : [];
  // Loading and Unloading is a field the SA prints as well as a tick; said once.
  const dockListed = missing.some((m) => m.key === 'loading' || m.key === 'unloading');
  if (party === 'client') {
    for (const m of missing) {
      out.push({ id: `r-${m.key}`, text: m.hint ? `${m.label}: ${m.hint}` : `${m.label} is missing.`, flagged: false, target: { type: 'readiness', key: m.key } });
    }
    if (!review.sendTo && !missing.some((m) => m.key === 'clientEmail')) {
      out.push({ id: 'f-client', text: 'The client has no email address to send the agreement to.', flagged: false, target: { type: 'fact', key: 'client' } });
    }
  }
  for (const c of reviewChecks(party)) {
    const blocked = checkBlockedBy(c.key, review.gate);
    if (!blocked) continue;
    blockedKeys.add(c.key);
    if (c.key === 'dock' && dockListed) continue;
    out.push({ id: `c-${c.key}`, text: blocked, flagged: false, target: { type: 'check', key: c.key } });
  }
  if (party === 'client') {
    review.accessorialHints.forEach((h, i) => {
      out.push({ id: `a-${i}`, text: h, flagged: false, target: { type: 'fact', key: 'accessorials' } });
    });
    (review.services ?? []).filter(serviceNeedsProvider).forEach((s, i) => {
      out.push({
        id: `s-${i}`,
        text: `${s.label}: ${s.providerGone ? 'the provider picked is no longer in the directory' : 'no provider picked from the 3rd party directory'}.`,
        flagged: false,
        target: { type: 'fact', key: 'services' },
      });
    });
  }
  if (party === 'carrier') {
    // The Dispatch Sheet pays the carrier for these inside carrier pay
    // (2026-12-11); unpriced, the carrier's freight silently absorbs them.
    // `=== null` on purpose: a review frozen before the field has none.
    (review.services ?? []).filter((s) => s.arrangedBy === 'carrier' && s.carrierAmount === null).forEach((s, i) => {
      out.push({
        id: `cp-${i}`,
        text: `${s.label}: arranged by the carrier, but no carrier price is entered. Enter what the carrier gets for it (0 if it is covered by the freight).`,
        flagged: false,
        target: { type: 'fact', key: 'services' },
      });
    });
  }
  for (const key of flagged) {
    const c = reviewChecks(party).find((x) => x.key === key);
    // Already on the list with the reason TTMS found; once is enough.
    if (!c || blockedKeys.has(key)) continue;
    out.push({ id: `x-${key}`, text: `${c.label} — marked as not right. ${c.detail}`, flagged: true, target: { type: 'check', key } });
  }
  return out;
}

export function isReviewCheckKey(party: AgreementParty, value: unknown): value is string {
  return typeof value === 'string' && reviewChecks(party).some((c) => c.key === value);
}

/**
 * What a `changed` round's note says happened, without what it says will
 * happen next. The note is written once, when the hold is raised, and is
 * kept word for word as the record — but "the link is on hold until this is
 * sent again" stops being true the moment it is sent, and a panel still
 * saying it reads as if the client were stuck (2026-10-29). So once a round
 * is sent the panel shows only the first part, which stays true for ever;
 * the verification record keeps printing the whole note.
 *
 * Matched against the fixed wording in src/lib/clientAgreements.ts and
 * src/lib/carrierAgreements.ts. Change either and change this; a note that
 * matches neither (older wording) is returned whole, never cut wrongly.
 */
export function changeSummary(note: string): string {
  const changed = /^The order changed after .+? was sent: [^.]*\./.exec(note);
  if (changed) return changed[0];
  // A carrier swap. Carrier names can hold a full stop ("Inc."), so the cut is
  // at the fixed sentence that follows rather than at the first full stop.
  const swap = /^(The carrier changed from .+?\.)\s+The Dispatch Sheet sent to the previous carrier/.exec(note);
  if (swap) return swap[1];
  return note;
}

/**
 * The items still needed on this party's review. With `facts`, an item
 * ticked earlier whose file has since gone — a license deleted, a picture
 * removed — counts as outstanding again.
 */
export function outstandingChecks(
  party: AgreementParty,
  checks: Record<string, unknown>,
  facts?: SaGateFacts | null,
): SaReviewCheck[] {
  return reviewChecks(party).filter((c) => !checks[c.key] || checkBlockedBy(c.key, facts) !== null);
}

/**
 * What the signing page asks the browser about itself, beyond the user agent
 * header. Every key is optional: most browsers answer only some of them, and
 * all of it is the signer's browser speaking, so it is evidence, never proof.
 *
 * - `model` — User-Agent Client Hints (`getHighEntropyValues`), which only
 *   Chromium browsers offer. Chrome stopped putting the model in the user
 *   agent itself ("Android 10; K"), so this is the only place it still comes
 *   from. iPhones never give one, in any browser.
 * - `touchPoints` — `navigator.maxTouchPoints`. An iPad has claimed to be a
 *   Mac since iPadOS 13, and a touch screen is what tells the two apart.
 */
export interface DeviceHints {
  model?: string;
  mobile?: boolean;
  platform?: string;
  platformVersion?: string;
  touchPoints?: number;
}

/**
 * The hints as the signing route accepts them: from the request body, so
 * typed, trimmed and capped — like the user agent, they land on the record.
 */
export function cleanDeviceHints(raw: unknown): DeviceHints {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const text = (v: unknown, max: number) =>
    typeof v === 'string' ? v.replace(/[^\x20-\x7E]/g, '').trim().slice(0, max) : '';
  const out: DeviceHints = {};
  const model = text(r.model, 60);
  if (model) out.model = model;
  if (typeof r.mobile === 'boolean') out.mobile = r.mobile;
  const platform = text(r.platform, 30);
  if (platform) out.platform = platform;
  const platformVersion = text(r.platformVersion, 30);
  if (platformVersion) out.platformVersion = platformVersion;
  if (typeof r.touchPoints === 'number' && Number.isFinite(r.touchPoints)) {
    out.touchPoints = Math.max(0, Math.min(20, Math.round(r.touchPoints)));
  }
  return out;
}

export type DeviceKind = 'phone' | 'tablet' | 'computer' | 'unknown';

/**
 * The device line on a signature: "Chrome on an Android phone (Pixel 8)",
 * "Safari on an iPhone (model not shared)", "Edge on a Windows computer".
 *
 * Signatures made before the hints existed say "Chrome on Windows" or
 * "Safari on iPhone (mobile)" and are left as they were recorded.
 */
export function describeDevice(userAgent: string, hints: DeviceHints = {}): string {
  const ua = userAgent || '';
  if (!ua && !hints.model) return 'Unknown device';
  // Order matters: Edge and Opera both say "Chrome", and Chrome says "Safari".
  const browser =
    /Edg\/|EdgA\/|EdgiOS\//.test(ua) ? 'Edge'
    : /SamsungBrowser\//.test(ua) ? 'Samsung Internet'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
    : /Firefox\/|FxiOS/.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS/.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : 'a browser';

  const touch = (hints.touchPoints ?? 0) > 1;
  let kind: DeviceKind;
  let where: string;
  if (/iPhone|iPod/.test(ua)) { kind = 'phone'; where = 'an iPhone'; }
  else if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch)) { kind = 'tablet'; where = 'an iPad'; }
  else if (/Android/.test(ua)) {
    // Android tablets leave "Mobile" out of the user agent; the hint, where
    // the browser gives it, is the more direct answer.
    const mobile = hints.mobile ?? /Mobile/.test(ua);
    kind = mobile ? 'phone' : 'tablet';
    where = mobile ? 'an Android phone' : 'an Android tablet';
  }
  else if (/CrOS/.test(ua)) { kind = 'computer'; where = 'a Chromebook'; }
  else if (/Windows/.test(ua)) { kind = 'computer'; where = 'a Windows computer'; }
  else if (/Mac OS X|Macintosh/.test(ua)) { kind = 'computer'; where = 'a Mac'; }
  else if (/Linux/.test(ua)) { kind = 'computer'; where = 'a Linux computer'; }
  else if (hints.mobile) { kind = 'phone'; where = 'a phone'; }
  else { kind = 'unknown'; where = 'an unknown device'; }

  // A computer never says what make it is, so saying "model not shared"
  // there would read as something missing. A phone or tablet always gets a
  // model or that note, so nobody wonders whether we forgot to look.
  if (kind !== 'phone' && kind !== 'tablet') return `${browser} on ${where}`;
  const model = hints.model || legacyAndroidModel(ua);
  if (!model) return `${browser} on ${where} (model not shared)`;
  // Samsung reports a code; the name goes first and the code stays beside it.
  const name = samsungModelName(model);
  return `${browser} on ${where} (${name ? `${name}, model ${model}` : `model ${model}`})`;
}

/**
 * The model from an older Android user agent ("Android 13; SM-S918B Build/…"),
 * for browsers that still send one and do not answer the hints. Chrome's
 * reduced agent puts a frozen "K" there, and Firefox "Mobile" or "Tablet" —
 * none of them a model.
 */
function legacyAndroidModel(ua: string): string {
  const m = /Android [\d.]+;\s*(?:[a-z]{2}[-_][a-z]{2};\s*)?([^;)]+?)(?:\s+Build\/[^;)]*)?[;)]/i.exec(ua);
  const model = m?.[1]?.trim() ?? '';
  return !model || /^(K|wv|Mobile|Tablet)$/i.test(model) ? '' : model.slice(0, 60);
}

/**
 * Everything a reviewer checks the request against, as the review screen
 * draws it. Built by `buildSaReview()`; also frozen onto a round at the
 * moment the SA is sent, as `dispatched`, so the record shows the facts as
 * they stood then rather than as they stand when somebody looks.
 */
export interface SaReview {
  readiness: ReadinessItem[];
  sendTo: { name: string; email: string } | null;
  /**
   * SA only: `sendTo` is a recipient chosen for this load on the review
   * (`Order.saRecipient`) rather than the client's main contact, which is
   * `mainContact`. Absent on carrier reviews and on reviews frozen before
   * 2026-11-06.
   */
  sendToChosen?: boolean;
  mainContact?: { name: string; email: string } | null;
  carrier: {
    name: string; dot: string; mc: string; phone: string; email: string;
    insuranceExpiration: number | null; insuranceOnFile: boolean;
    fmcsaCheckedAt: number | null; fmcsaPhone: string; fmcsaConcerns: FmcsaConcern[] | null;
  } | null;
  pickupDate: number | null;
  agreedRate: number;
  carrierPay: number;
  brokerFee: number;
  hasClientPayment: boolean;
  /**
   * The client signed the SA, or a waiver was recorded — the carrier
   * agreement cannot go out before (clientSignatureSatisfied()).
   */
  clientSigned: boolean;
  gate: SaGateFacts;
  /** What the freight still needs that the order does not say — see accessorialHints(). */
  accessorialHints: string[];
  /** What it needs that the order does cover. Absent on reviews frozen before 2026-11-06. */
  accessorialCovered?: string[];
  /**
   * Every additional service with a cost, and the provider doing it as the
   * directory has them now (frozen with the round, like the carrier's facts).
   * Absent on reviews frozen before 2026-11-06.
   */
  services?: ReviewService[];
  /**
   * What the order asks for (ramps, a liftgate…), as labels, shown under the
   * accessorials item on the SA and the equipment item on the Dispatch Sheet.
   * Absent on reviews frozen before 2026-10-15.
   */
  accessorials?: string[];
  /**
   * Who loads at pickup and who unloads at delivery, as the agreements print
   * it (dockEndText()), with the 3rd party's provider when one is picked. ''
   * for an end nobody is set on. Shown under the loading and unloading item.
   * Absent on reviews frozen before 2026-11-13.
   */
  dock?: { pickup: string; delivery: string };
  /** The client's own addresses, for the CC picker. Empty for a non-reviewer, and never frozen. */
  clientContacts: { name: string; email: string }[];
}

/**
 * One additional service on the review, with who does it. `provider` is read
 * fresh from the directory, not from the name copied onto the order, so the
 * reviewer sees the number they would actually ring. `providerGone` is a
 * provider that was picked and is no longer in the directory.
 */
export interface ReviewService {
  label: string;
  amount: number | null;
  arrangedBy: ServiceArranger | null;
  /**
   * What the carrier is paid for it, on a carrier-arranged line; null when
   * not priced yet. Absent on reviews frozen before 2026-12-11, which are
   * never flagged for it.
   */
  carrierAmount?: number | null;
  /** Where the provider came from: the line itself, or the Loading and Unloading answer. */
  via: 'service' | 'dock' | null;
  provider: ReviewProvider | null;
  providerGone: boolean;
}

export interface ReviewProvider {
  id: string;
  name: string;
  contactName: string;
  phone: string;
  phoneRegion: PhoneRegion | null;
  email: string;
  /** "Dallas, TX". */
  place: string;
  services: string[];
  /** How often TTL has paid them, and when last — not voided. A track record, not a check. */
  paymentCount: number;
  lastPaidOn: string | null;
}

/**
 * Whether a service with no provider picked is worth a warning: only when we
 * are the ones booking it (TTL) or nobody has said who is. The client, the
 * shipper, the consignee and the carrier find their own.
 */
export function serviceNeedsProvider(s: Pick<ReviewService, 'arrangedBy' | 'provider' | 'providerGone'>): boolean {
  return (s.arrangedBy === 'ttl' || s.arrangedBy === null) && (!s.provider || s.providerGone);
}

/** One email of the SA: the first, a resend, or a revision. */
export interface SaSend {
  at: number;
  byName: string;
  sentTo: string;
  cc: string[];
  /** The version of the client's link that went out. */
  version: number;
  kind: 'new' | 'resend' | 'revision';
}

/**
 * One round of the review, kept for good at `saRequests/{orderId}/rounds/{id}`.
 *
 * The request document is the round in progress and is replaced whenever a
 * new one opens — a broker asking again, or an order change after the SA
 * went out. Before that happens, and at every step that matters (sent, done,
 * sent back), the whole request is copied here, ticks and all. So a load
 * keeps every review it ever had, each with who ticked what and when, beside
 * the version of the SA it sent.
 *
 * A send with no request open — an older load, or dispatch sending straight
 * from Client Confirmation — is recorded as a round too (`direct`), with no
 * ticks, so the record of what went out and what TTMS knew then is complete.
 */
export interface SaRound {
  party: AgreementParty;
  id: string;
  kind: 'review' | 'direct';
  /** Where the round ended up. `open`/`sent` on a superseded round is where it was when replaced. */
  status: SaRequestStatus | 'direct';
  reason: 'requested' | 'changed' | null;
  note: string;
  requestedByName: string;
  requestedAt: number;
  checks: Record<string, SaCheckMark>;
  sentAt: number | null;
  sentByName: string | null;
  sentTo: string | null;
  sentCc: string[];
  /** The SA version this round sent. Null when it never sent one. */
  saVersion: number | null;
  /** The facts at the first send. Null on a round that never sent, and on rounds from before this was kept. */
  dispatched: SaReview | null;
  sends: SaSend[];
  doneAt: number | null;
  doneByName: string | null;
  returnedAt: number | null;
  returnedByName: string | null;
  returnReason: string | null;
  /** What the reviewer marked wrong when sending it back. */
  returnedChecks: string[];
  /** When a newer round replaced it. */
  supersededAt: number | null;
}
