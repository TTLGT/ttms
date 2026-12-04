/**
 * A request for dispatch to post a load on DAT, and keep the post right.
 *
 * ## Why it exists
 *
 * Until 2026-12 brokers typed a twelve-line template into a WhatsApp group
 * ("PLEASE POST TO DAT …"), and sent the whole thing again to change one
 * number ("PLEASE UPDATE THIS POST … please increase rate to 12,000").
 * Dispatch had to find the unanswered messages in the scroll and spot the
 * difference between two copies themselves, and nothing reminded anybody to
 * take a post down once a truck was found.
 *
 * Here the template is filled in from the load (`draftFromOrder()`), the
 * broker checks it and sends it, and dispatch works it from the load or from
 * Approvals. TTMS keeps two copies of the details:
 *
 *   - `asked` — what the broker wants on DAT now;
 *   - `live`  — what dispatch last confirmed they put on DAT.
 *
 * An update is just a new `asked`; `changedFields()` between the two is the
 * whole of what dispatch has to do. Two updates before dispatch gets to it
 * stay one update with the newest numbers.
 *
 * ## TTMS does not post to DAT itself
 *
 * DAT only takes posts by machine through its paid API, which needs a
 * contract. A person still presses Post in DAT; this is the request and the
 * record of it. If API access arrives, `asked` is what would be sent.
 *
 * ## Shape
 *
 * One document per load, `datPosts/{orderId}` — the id being the order's is
 * what makes "one post per load" free. Closed to the browser (no rule
 * matches it); read and written through /api/orders/{id}/dat-post and
 * /api/dat-posts. A small summary is mirrored onto the order as `datPost`
 * (`DatPostSummary`) so the Orders list can show "On DAT" without a read per
 * row.
 *
 * Who works it: `orders.sendAgreement` — admin and dispatch, the people who
 * send the SA and the BOL. Who asks: anybody who can open the load and holds
 * `orders.view` (everybody but interns).
 */

export const DAT_POSTS_COLLECTION = 'datPosts';

// ── Truck types ──────────────────────────────────────────────────────────────

/**
 * The truck types brokers here ask for, by the name DAT's own form uses.
 * Stored as the id, so never rename one; add new ones at the end.
 */
export const DAT_EQUIPMENT = [
  { id: 'rgn',         label: 'RGN',              short: 'RGN' },
  { id: 'step_deck',   label: 'Step deck (SD)',   short: 'SD' },
  { id: 'flatbed',     label: 'Flatbed',          short: 'Flatbed' },
  { id: 'lowboy',      label: 'Lowboy',           short: 'Lowboy' },
  { id: 'double_drop', label: 'Double drop',      short: 'Double drop' },
  { id: 'hotshot',     label: 'Hotshot',          short: 'Hotshot' },
  { id: 'conestoga',   label: 'Conestoga',        short: 'Conestoga' },
  { id: 'van',         label: 'Dry van',          short: 'Van' },
  { id: 'reefer',      label: 'Reefer',           short: 'Reefer' },
  { id: 'power_only',  label: 'Power only',       short: 'Power only' },
  { id: 'car_carrier', label: 'Car carrier',      short: 'Car carrier' },
] as const;

export type DatEquipment = (typeof DAT_EQUIPMENT)[number]['id'];

export function isDatEquipment(v: unknown): v is DatEquipment {
  return DAT_EQUIPMENT.some((e) => e.id === v);
}

export function equipmentShort(id: string): string {
  return DAT_EQUIPMENT.find((e) => e.id === id)?.short ?? id;
}

/**
 * The truck type a load's `transportType` reads as, for the first guess on
 * the form. Typed text, so matched loosely; nothing when it is not a truck
 * DAT lists (a tow truck), and the broker ticks one.
 */
export function equipmentFromTransport(transportType: string | null | undefined): DatEquipment[] {
  const t = (transportType ?? '').toLowerCase();
  if (!t) return [];
  if (t.includes('rgn')) return ['rgn'];
  if (t.includes('lowboy')) return ['lowboy'];
  if (t.includes('step')) return ['step_deck'];
  if (t.includes('double')) return ['double_drop'];
  if (t.includes('hot')) return ['hotshot'];
  if (t.includes('conestoga')) return ['conestoga'];
  if (t.includes('flat')) return ['flatbed'];
  if (t.includes('reefer')) return ['reefer'];
  if (t.includes('van')) return ['van'];
  if (t.includes('power')) return ['power_only'];
  if (t.includes('car carrier')) return ['car_carrier'];
  return [];
}

// ── The details ──────────────────────────────────────────────────────────────

/** Every line of the old WhatsApp template, as stored. */
export interface DatPostDetails {
  originCity: string;
  originState: string;
  originZip: string;
  destCity: string;
  destState: string;
  destZip: string;
  /** YYYY-MM-DD. */
  pickupEarliest: string;
  /** YYYY-MM-DD; '' means the same day as earliest. */
  pickupLatest: string;
  full: boolean;
  equipment: DatEquipment[];
  /** Feet. */
  lengthFt: number | null;
  /** Pounds. */
  weightLbs: number | null;
  commodity: string;
  /** Without the extension — `commentsLine()` puts "EXT 213" in front. */
  comments: string;
  extension: string;
  referenceId: string;
  /**
   * Rate/Trip: what we offer the truck. Starts as the quote's carrier pay when
   * it has one, otherwise empty for the broker to type; required either way.
   * Never the client's rate (`agreedRate`) — that would advertise our margin.
   */
  rate: number | null;
}

export const EMPTY_DETAILS: DatPostDetails = {
  originCity: '', originState: '', originZip: '', destCity: '', destState: '', destZip: '',
  pickupEarliest: '', pickupLatest: '', full: true, equipment: [], lengthFt: null, weightLbs: null,
  commodity: '', comments: '', extension: '', referenceId: '', rate: null,
};

const MAX_TEXT = 300;
const isoDay = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
const text = (v: unknown, max = 80) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const num = (v: unknown, max: number): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[$,\s']/g, '')) : NaN;
  return Number.isFinite(n) && n > 0 && n <= max ? Math.round(n * 100) / 100 : null;
};

/** What the server keeps of a request body. Unknown keys are dropped. */
export function cleanDetails(raw: unknown): DatPostDetails {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const equipment = Array.isArray(r.equipment) ? [...new Set(r.equipment.filter(isDatEquipment))] : [];
  return {
    originCity: text(r.originCity), originState: text(r.originState, 40), originZip: text(r.originZip, 12),
    destCity: text(r.destCity), destState: text(r.destState, 40), destZip: text(r.destZip, 12),
    pickupEarliest: isoDay(r.pickupEarliest), pickupLatest: isoDay(r.pickupLatest),
    full: r.full !== false,
    equipment,
    lengthFt: num(r.lengthFt, 200),
    weightLbs: num(r.weightLbs, 500_000),
    commodity: text(r.commodity, 160),
    comments: text(r.comments, MAX_TEXT),
    extension: text(r.extension, 12),
    referenceId: text(r.referenceId, 30),
    rate: num(r.rate, 1_000_000),
  };
}

/** A note from the broker ("please increase rate") or dispatch ("which trailer?"). */
export function cleanNote(v: unknown): string {
  return typeof v === 'string' ? v.trim().slice(0, 500) : '';
}

/**
 * What must be there before a request can go to dispatch — DAT refuses a post
 * without a lane, a date or a truck type, and the office decided (2026-12-04)
 * that every post carries a rate, the broker's Reference ID and their
 * extension at the start of the comments. Sending is refused while any is
 * missing (the server checks again).
 */
export function blockingGaps(d: DatPostDetails): string[] {
  const out: string[] = [];
  if (!d.originCity || !d.originState) out.push('Origin city and state');
  if (!d.destCity || !d.destState) out.push('Destination city and state');
  if (!d.pickupEarliest) out.push('Pickup earliest');
  if (d.pickupLatest && d.pickupEarliest && d.pickupLatest < d.pickupEarliest) out.push('Pickup latest is before earliest');
  if (d.equipment.length === 0) out.push('At least one truck type');
  if (!d.rate) out.push('Rate/Trip');
  if (!d.referenceId) out.push('Reference ID');
  if (!d.extension) out.push('Your extension (EXT)');
  return out;
}

/**
 * What dispatch would otherwise have to come back and ask for. Shown in red
 * on the form, but not refused: a broker may genuinely not know a weight yet.
 */
export function softGaps(d: DatPostDetails): string[] {
  const out: string[] = [];
  if (!d.originZip) out.push('Origin ZIP');
  if (!d.destZip) out.push('Destination ZIP');
  if (!d.lengthFt) out.push('Length');
  if (!d.weightLbs) out.push('Weight');
  if (!d.commodity) out.push('Commodity');
  return out;
}

/** Field keys of `softGaps()` / `blockingGaps()`, for outlining the boxes. */
export function gapKeys(d: DatPostDetails): Set<keyof DatPostDetails> {
  const s = new Set<keyof DatPostDetails>();
  if (!d.originCity) s.add('originCity');
  if (!d.originState) s.add('originState');
  if (!d.originZip) s.add('originZip');
  if (!d.destCity) s.add('destCity');
  if (!d.destState) s.add('destState');
  if (!d.destZip) s.add('destZip');
  if (!d.pickupEarliest) s.add('pickupEarliest');
  if (d.equipment.length === 0) s.add('equipment');
  if (!d.lengthFt) s.add('lengthFt');
  if (!d.weightLbs) s.add('weightLbs');
  if (!d.commodity) s.add('commodity');
  if (!d.rate) s.add('rate');
  if (!d.referenceId) s.add('referenceId');
  if (!d.extension) s.add('extension');
  return s;
}

// ── Printing it the way DAT's form takes it ─────────────────────────────────

/** 12/03 — DAT's own form and the old template both write the day this way. */
export function datDay(iso: string): string {
  return iso ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}` : '';
}

const plain = (n: number | null) => (n == null ? '' : String(n));
const grouped = (n: number | null) => (n == null ? '' : n.toLocaleString('en-US', { maximumFractionDigits: 2 }));

export function commentsLine(d: DatPostDetails): string {
  return [d.extension ? `EXT ${d.extension}` : '', d.comments].filter(Boolean).join(' /// ');
}

export interface DatLine {
  key: string;
  label: string;
  /** What the Copy button puts on the clipboard: what DAT's box accepts. */
  copy: string;
  /** What the screen shows. */
  shown: string;
}

/**
 * The lines in the order DAT's form asks for them. Numbers are copied bare
 * (no commas, no dollar sign) because DAT's number boxes refuse anything
 * else; they are shown grouped so a person can read them.
 */
export function datLines(d: DatPostDetails): DatLine[] {
  const origin = [d.originCity, d.originState, d.originZip].filter(Boolean).join(', ');
  const dest = [d.destCity, d.destState, d.destZip].filter(Boolean).join(', ');
  const latest = d.pickupLatest || d.pickupEarliest;
  return [
    { key: 'origin', label: 'Origin', copy: origin, shown: origin },
    { key: 'destination', label: 'Destination', copy: dest, shown: dest },
    { key: 'pickupEarliest', label: 'Pickup earliest', copy: datDay(d.pickupEarliest), shown: datDay(d.pickupEarliest) },
    { key: 'pickupLatest', label: 'Pickup latest', copy: datDay(latest), shown: datDay(latest) },
    { key: 'full', label: 'Full / partial', copy: d.full ? 'FULL' : 'PARTIAL', shown: d.full ? 'Full' : 'Partial' },
    { key: 'lengthFt', label: 'Length (ft)', copy: plain(d.lengthFt), shown: d.lengthFt ? `${grouped(d.lengthFt)}'` : '' },
    { key: 'weightLbs', label: 'Weight (lbs)', copy: plain(d.weightLbs), shown: grouped(d.weightLbs) },
    { key: 'commodity', label: 'Commodity', copy: d.commodity, shown: d.commodity },
    { key: 'comments', label: 'Comments', copy: commentsLine(d), shown: commentsLine(d) },
    { key: 'referenceId', label: 'Reference ID', copy: d.referenceId, shown: d.referenceId },
    { key: 'rate', label: 'Rate/Trip', copy: plain(d.rate), shown: d.rate ? `$${grouped(d.rate)}` : '' },
  ];
}

/**
 * The old WhatsApp message, word for word, so the group still works while
 * people move over. One per truck type would be noise; the types are listed
 * on one line the way brokers wrote "Please one post for RGN and one for SD".
 */
export function whatsappText(d: DatPostDetails, heading = 'PLEASE POST TO DAT', note = ''): string {
  const latest = d.pickupLatest || d.pickupEarliest;
  return [
    heading,
    '',
    `Zip code Origin: ${[d.originCity, d.originState, d.originZip].filter(Boolean).join(', ')}`,
    `Zip code Destination: ${[d.destCity, d.destState, d.destZip].filter(Boolean).join(', ')}`,
    `Pickup earliest: ${datDay(d.pickupEarliest)}`,
    `Pickup latest: ${datDay(latest)}`,
    `Equipment details: ${d.full ? 'FULL' : 'PARTIAL'}`,
    `Equipment Type: ${d.equipment.map(equipmentShort).join(' + ')}`,
    `Length (ft): ${d.lengthFt ? `${grouped(d.lengthFt)}'` : ''}`,
    `Weight (lbs): ${grouped(d.weightLbs)}`,
    `Commodity: ${d.commodity}`,
    `Comments: ${commentsLine(d)}`,
    `Reference ID: ${d.referenceId}`,
    `Rate/Trip: ${d.rate ? `$${grouped(d.rate)}` : ''}`,
    ...(note ? ['', note] : []),
  ].join('\n');
}

// ── What changed ─────────────────────────────────────────────────────────────

export interface DatChange { label: string; from: string; to: string }

/** Every line that differs between what is on DAT and what is asked now. */
export function changedFields(live: DatPostDetails | null, asked: DatPostDetails): DatChange[] {
  if (!live) return [];
  const a = datLines(live);
  const b = datLines(asked);
  const out: DatChange[] = [];
  b.forEach((line, i) => {
    if (line.shown !== a[i].shown) out.push({ label: line.label, from: a[i].shown || '—', to: line.shown || '—' });
  });
  const was = live.equipment.map(equipmentShort).join(', ');
  const now = asked.equipment.map(equipmentShort).join(', ');
  if (was !== now) out.push({ label: 'Truck types', from: was || '—', to: now || '—' });
  return out;
}

export function sameDetails(a: DatPostDetails | null, b: DatPostDetails): boolean {
  return !!a && changedFields(a, b).length === 0;
}

// ── Where it stands ──────────────────────────────────────────────────────────

/**
 * - `to_post`    asked, nothing on DAT yet;
 * - `posted`     on DAT exactly as asked;
 * - `to_update`  on DAT, but the broker changed something;
 * - `needs_info` dispatch sent it back with a question;
 * - `to_remove`  the broker asked for it to come down;
 * - `removed`    off DAT (or withdrawn before it ever went up).
 *
 * "Covered" is not a status: a post up on a load that now has a carrier, or
 * was cancelled, is worked out when read (`isCovered()`), so nothing has to
 * remember to set it.
 */
export type DatPostStatus = 'to_post' | 'posted' | 'to_update' | 'needs_info' | 'to_remove' | 'removed';

export const DAT_STATUS_LABEL: Record<DatPostStatus, string> = {
  to_post: 'Waiting for dispatch',
  posted: 'On DAT',
  to_update: 'Update asked',
  needs_info: 'Dispatch needs info',
  to_remove: 'Take-down asked',
  removed: 'Off DAT',
};

export function isDatPostStatus(v: unknown): v is DatPostStatus {
  return typeof v === 'string' && v in DAT_STATUS_LABEL;
}

/** Up on DAT right now, as far as TTMS knows. */
export const isUp = (s: DatPostStatus) => s === 'posted' || s === 'to_update' || s === 'to_remove';

/** The load no longer needs a truck: it has one, or it ended. */
export function isCovered(order: { carrierId?: unknown; status?: unknown } | null | undefined): boolean {
  if (!order) return false;
  return Boolean(order.carrierId) || order.status === 'cancelled' || order.status === 'completed';
}

/** Days a post stays up with no carrier before the broker is asked "still needed?". */
export const STILL_NEEDED_AFTER_DAYS = 3;

/** Today (YYYY-MM-DD, office time) is past the last pickup day the post offers. */
export function pickupPassed(d: DatPostDetails, today: string): boolean {
  const last = d.pickupLatest || d.pickupEarliest;
  return Boolean(last) && last < today;
}

/** The quick raises on the broker's card — most updates in the old chat were exactly this. */
export const RATE_STEPS = [250, 500, 1000] as const;

export interface DatEvent {
  at: number;
  byName: string;
  text: string;
}

/** Events kept on the record; older ones are still in the order's change log. */
export const MAX_EVENTS = 60;

export interface DatPost {
  orderId: string;
  orderNumber: string;
  status: DatPostStatus;
  asked: DatPostDetails;
  live: DatPostDetails | null;
  /** Truck types dispatch has confirmed are up for `asked` (first post) or `live`. */
  postedTypes: DatEquipment[];
  note: string;
  infoNote: string;
  requestedByUid: string;
  requestedByName: string;
  requestedAt: number;
  updatedAt: number;
  /** When `live` was last confirmed — the clock for "still needed?". */
  postedAt: number | null;
  closedAt: number | null;
  events: DatEvent[];
}

/** The slice mirrored onto the order as `datPost`, for the Orders list. Null once off DAT. */
export interface DatPostSummary {
  status: DatPostStatus;
  equipment: DatEquipment[];
  rate: number | null;
}

export function summaryOf(p: Pick<DatPost, 'status' | 'asked'>): DatPostSummary | null {
  if (p.status === 'removed') return null;
  return { status: p.status, equipment: p.asked.equipment, rate: p.asked.rate };
}

/**
 * The one-line tag on the Orders list and the load's header. "On DAT · RGN,
 * SD · $6,000" once it is up; what it is waiting on before that.
 */
export function summaryTag(s: DatPostSummary | null | undefined, covered = false): { text: string; tone: 'green' | 'amber' | 'red' } | null {
  if (!s || !isDatPostStatus(s.status) || s.status === 'removed') return null;
  const types = (s.equipment ?? []).map(equipmentShort).join(', ');
  const rate = s.rate ? ` · $${grouped(s.rate)}` : '';
  if (covered && isUp(s.status)) return { text: 'On DAT · take it down', tone: 'red' };
  if (s.status === 'posted') return { text: `On DAT · ${types}${rate}`, tone: 'green' };
  if (s.status === 'to_remove') return { text: 'DAT · take-down asked', tone: 'red' };
  return { text: `DAT · ${DAT_STATUS_LABEL[s.status].toLowerCase()}`, tone: 'amber' };
}

/** What dispatch has to do with it now, or null if nothing. Drives the queue and the badge. */
export function dispatchTodo(p: Pick<DatPost, 'status'>, covered: boolean): 'post' | 'update' | 'remove' | null {
  if (p.status === 'to_post') return covered ? null : 'post';
  if (p.status === 'to_update') return covered ? 'remove' : 'update';
  if (p.status === 'to_remove') return 'remove';
  if (p.status === 'posted' && covered) return 'remove';
  return null;
}

// ── Filling it in from the load ──────────────────────────────────────────────

interface DraftItem { description?: string; quantity?: number; length?: number; width?: number; height?: number; dimensionUnit?: string; weight?: number; weightUnit?: string; year?: string; make?: string; model?: string }

const INCHES: Record<string, number> = { in: 1, ft: 12, cm: 1 / 2.54, m: 100 / 2.54 };
const toFeet = (v: number | undefined, unit: string | undefined) =>
  v && v > 0 ? (v * (INCHES[unit ?? 'in'] ?? 1)) / 12 : 0;
const feet = (n: number) => `${Math.round(n * 2) / 2}'`.replace(/\.0'$/, "'");

/**
 * The broker's first draft, from the load. Plain JSON in, so it runs on the
 * server over the stored order — dates are worked out there, where they are
 * still Timestamps. `pickupEarliest` / `pickupLatest` arrive already as
 * YYYY-MM-DD.
 */
export function draftFromOrder(o: {
  origin?: { city?: string; state?: string; zip?: string } | null;
  destination?: { city?: string; state?: string; zip?: string } | null;
  pickupEarliest: string;
  pickupLatest: string;
  loadType?: string | null;
  transportType?: string | null;
  items: DraftItem[];
  weight?: number | null;
  commodity?: string | null;
  accessorials?: string[];
  carrierPay?: number | null;
  extension: string;
  referenceId: string;
}): DatPostDetails {
  const items = o.items.filter((i) => i && (i.description || i.length || i.weight || i.make));
  const longest = Math.max(0, ...items.map((i) => toFeet(i.length, i.dimensionUnit)));
  const lbs = items.reduce((t, i) => {
    const w = Number(i.weight) || 0;
    return t + (i.weightUnit === 'kg' ? w * 2.20462 : w) * (Number(i.quantity) || 1);
  }, 0) || Number(o.weight) || 0;
  const name = (i: DraftItem) => i.description?.trim()
    || [i.year, i.make, i.model].map((v) => v?.trim()).filter(Boolean).join(' ');
  const commodity = items.map(name).filter(Boolean).join(' / ') || (o.commodity ?? '').trim();
  const sizes = items
    .filter((i) => i.length || i.height || i.width)
    .map((i) => [
      i.length ? `${feet(toFeet(i.length, i.dimensionUnit))} L` : '',
      i.height ? `${feet(toFeet(i.height, i.dimensionUnit))} H` : '',
      i.width ? `${feet(toFeet(i.width, i.dimensionUnit))} W` : '',
    ].filter(Boolean).join(', '));
  const acc = new Set(o.accessorials ?? []);
  const comments = [
    acc.has('twic') ? 'TWIC card needed' : '',
    acc.has('hazmat') ? 'Hazmat' : '',
    commodity,
    ...sizes,
  ].filter(Boolean).join(' /// ');
  return {
    originCity: o.origin?.city ?? '', originState: o.origin?.state ?? '', originZip: o.origin?.zip ?? '',
    destCity: o.destination?.city ?? '', destState: o.destination?.state ?? '', destZip: o.destination?.zip ?? '',
    pickupEarliest: o.pickupEarliest,
    pickupLatest: o.pickupLatest && o.pickupLatest !== o.pickupEarliest ? o.pickupLatest : '',
    full: o.loadType !== 'partial' && o.loadType !== 'ltl',
    equipment: equipmentFromTransport(o.transportType),
    lengthFt: longest ? Math.ceil(longest * 2) / 2 : null,
    weightLbs: lbs ? Math.round(lbs) : null,
    commodity: commodity.slice(0, 160),
    comments: comments.slice(0, MAX_TEXT),
    extension: o.extension,
    referenceId: o.referenceId,
    rate: o.carrierPay && o.carrierPay > 0 ? o.carrierPay : null,
  };
}

/**
 * "Copy from a previous load": the old post's truck, freight, comments and
 * rate over this load's lane and dates. The lane and dates stay this load's
 * because they are what makes it this load.
 */
export function fromPrevious(previous: DatPostDetails, current: DatPostDetails): DatPostDetails {
  return {
    ...previous,
    originCity: current.originCity, originState: current.originState, originZip: current.originZip,
    destCity: current.destCity, destState: current.destState, destZip: current.destZip,
    pickupEarliest: current.pickupEarliest, pickupLatest: current.pickupLatest,
    extension: current.extension,
  };
}

/** A previous post offered on the form, newest first, same lane first. */
export interface PreviousPost {
  orderId: string;
  orderNumber: string;
  lane: string;
  at: number;
  sameLane: boolean;
  details: DatPostDetails;
}

/** One row of the DAT posts block on Approvals (GET /api/dat-posts). */
export interface DatPostRow {
  post: DatPost;
  covered: boolean;
  /** What dispatch has to do, or null — see dispatchTodo(). */
  todo: 'post' | 'update' | 'remove' | null;
  pickupPassed: boolean;
  carrierName: string;
}
