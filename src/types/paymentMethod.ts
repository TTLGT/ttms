/**
 * How money moves on a load — the "Price and Terms" block from BATS, which
 * brokers here already think in. Three admin-kept dropdowns:
 *
 * - `client`    — how the client pays us (ACH, card). Not in BATS; added here.
 *                 Seven of its methods are built in — see BUILT_IN_CLIENT_METHODS.
 * - `carrier`   — BATS's "Carrier Pay Terms": how and when the carrier is paid.
 * - `brokerFee` — BATS's "Broker Fee Terms": when our fee is collected.
 *
 * plus free-text special terms and, for loads where the money takes more than
 * one route, BATS's "complex terms" — see `ComplexTerms` below.
 *
 * The lists are an admin's to keep, in Settings → Payment terms, because the
 * options differ by company and change over time — a new factoring partner, a
 * card processor that raises its rate. They live on `appSettings/general`
 * rather than in a collection of their own: there are a handful of them, every
 * order form reads them, and the settings document is already one read that
 * every signed-in user is allowed.
 *
 * Each option can carry a fee for using it — a card surcharge, a quick-pay
 * discount — and says who pays that fee **by default**. The order can change
 * the payer; it cannot change the fee, which is the company's price for the
 * option rather than something negotiated per load.
 */

export type PaymentSide = 'client' | 'carrier' | 'brokerFee';

export const PAYMENT_SIDES: PaymentSide[] = ['client', 'carrier', 'brokerFee'];

/** `company` is us — the fee is absorbed by TTL rather than passed on. */
export type FeePayer = 'client' | 'carrier' | 'company';

export type FeeType = 'none' | 'flat' | 'percent';

export interface PaymentMethod {
  /** Client-generated, stable across renames. Orders keep it as a link back. */
  id: string;
  name: string;
  feeType: FeeType;
  /** Dollars for `flat`, a percentage (3 = 3%) for `percent`, 0 for `none`. */
  feeAmount: number;
  feePayer: FeePayer;
  /**
   * Set on the client methods TTMS knows by name (2026-12-17) — see
   * BUILT_IN_CLIENT_METHODS. Absent on everything an admin added.
   */
  builtIn?: BuiltInClientMethod;
}

/**
 * The client payment methods that are part of TTMS rather than the admin's
 * list (decided 2026-12-17). Each will get a flow of its own when it is picked
 * on an order — card details, wire instructions — so code needs a name for it
 * that an admin cannot rename or delete out from under it. The key is that
 * name; never rename one, it is stored.
 *
 * What stays the admin's: the fee type, the amount and who pays by default.
 * What does not: the name, and whether it is on the list. Custom methods can
 * still be added beside them for anything new.
 *
 * `aliases` are the names an admin had typed before this existed, matched
 * case-insensitively once, so an existing entry is adopted — fee and id kept,
 * which keeps every order's `methodId` link pointing at it — rather than
 * shadowed by a second "ACH".
 */
export type BuiltInClientMethod = 'ach' | 'card' | 'wire' | 'zelle' | 'paypal' | 'check' | 'otr_ach';

export const BUILT_IN_CLIENT_METHODS: { key: BuiltInClientMethod; name: string; aliases: string[] }[] = [
  { key: 'ach',     name: 'ACH',               aliases: [] },
  { key: 'card',    name: 'Credit/debit card', aliases: ['credit card', 'debit card', 'card', 'cc', 'credit/debit'] },
  { key: 'wire',    name: 'Wire',              aliases: ['wire transfer'] },
  { key: 'zelle',   name: 'Zelle',             aliases: [] },
  { key: 'paypal',  name: 'PayPal',            aliases: [] },
  { key: 'check',   name: 'Check',             aliases: ['cheque'] },
  { key: 'otr_ach', name: 'OTR ACH',           aliases: ['otr'] },
];

function isBuiltInClientMethod(v: unknown): v is BuiltInClientMethod {
  return BUILT_IN_CLIENT_METHODS.some((b) => b.key === v);
}

/**
 * The client's list with every built-in method present, first and in the
 * fixed order, then the admin's own in their order. An entry already marked
 * `builtIn` is that method; failing that, one whose name matches is adopted;
 * failing that, the method is added with no fee, under an id derived from its
 * key so it is the same id on every read until somebody saves.
 */
export function withBuiltInClientMethods(methods: PaymentMethod[]): PaymentMethod[] {
  const rest = [...methods];
  const take = (test: (m: PaymentMethod) => boolean): PaymentMethod | undefined => {
    const i = rest.findIndex(test);
    return i === -1 ? undefined : rest.splice(i, 1)[0];
  };
  const fixed = BUILT_IN_CLIENT_METHODS.map((b) => {
    const names = [b.name, ...b.aliases].map((n) => n.toLowerCase());
    const found = take((m) => m.builtIn === b.key)
      ?? take((m) => !m.builtIn && names.includes(m.name.trim().toLowerCase()));
    return found
      ? { ...found, name: b.name, builtIn: b.key }
      : { id: `pm_builtin_${b.key}`, name: b.name, feeType: 'none' as const, feeAmount: 0, feePayer: 'client' as const, builtIn: b.key };
  });
  // A custom entry cannot carry a built-in key the list already filled.
  return [...fixed, ...rest.map(({ builtIn: _drop, ...m }) => m)];
}

/**
 * What an order records about the option chosen for it.
 *
 * A **copy** of the option as it stood when it was picked, not a reference
 * read back through the settings — the same reasoning as an order keeping its
 * own `driverName`. If an admin raises a card fee from 3% to 3.5% next month,
 * the loads already booked at 3% must still say 3%; and an option removed from
 * the list must not leave its loads with a blank. `methodId` is only a link
 * back, used to preselect the dropdown.
 */
export interface OrderPaymentTerms {
  methodId: string;
  methodName: string;
  feeType: FeeType;
  feeAmount: number;
  /** Starts as the option's default; the broker may change it on the load. */
  feePayer: FeePayer;
}

export const FEE_TYPES: FeeType[] = ['none', 'flat', 'percent'];
export const FEE_PAYERS: FeePayer[] = ['client', 'carrier', 'company'];

export const FEE_TYPE_LABEL: Record<FeeType, string> = {
  none: 'No fee',
  flat: 'Flat ($)',
  percent: 'Percent (%)',
};

export const FEE_PAYER_LABEL: Record<FeePayer, string> = {
  client: 'Client',
  carrier: 'Carrier',
  company: 'TTL (us)',
};

export const PAYMENT_SIDE_LABEL: Record<PaymentSide, string> = {
  client: 'Client Payment Method',
  carrier: 'Carrier Pay Terms',
  brokerFee: 'Broker Fee Terms',
};

/** Where each side's list is kept on `appSettings/general`. */
export const PAYMENT_LIST_KEY = {
  client: 'clientPaymentMethods',
  carrier: 'carrierPaymentMethods',
  brokerFee: 'brokerFeeTermOptions',
} as const satisfies Record<PaymentSide, string>;

/** Enough for any real list, and a stop on a runaway document. */
export const MAX_PAYMENT_METHODS = 50;
const MAX_NAME = 60;

export function blankPaymentMethod(): PaymentMethod {
  return {
    // Same cheap id as blankCommodityItem: crypto.randomUUID is missing on
    // plain-http origins other than localhost.
    id: `pm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    name: '',
    feeType: 'none',
    feeAmount: 0,
    feePayer: 'client',
  };
}

export function termsFromMethod(m: PaymentMethod): OrderPaymentTerms {
  return {
    methodId: m.id,
    methodName: m.name,
    feeType: m.feeType,
    feeAmount: m.feeAmount,
    feePayer: m.feePayer,
  };
}

/**
 * The fee in dollars. A percentage is taken of the money that option moves:
 * the Total Tariff for the client's method, the carrier pay for the carrier's
 * terms, the broker fee for the broker fee terms — see `feeBase`.
 * Worked out when shown rather than stored, so correcting the rate after the
 * method was picked cannot leave a stale fee behind.
 */
export function paymentFee(terms: Pick<OrderPaymentTerms, 'feeType' | 'feeAmount'>, base: number): number {
  if (terms.feeType === 'flat') return terms.feeAmount;
  if (terms.feeType === 'percent') return Math.round((base || 0) * terms.feeAmount) / 100;
  return 0;
}

/** "3%", "$25.00" — the fee as the option defines it, before any rate. */
export function feeRateLabel(terms: Pick<OrderPaymentTerms, 'feeType' | 'feeAmount'>): string {
  if (terms.feeType === 'flat') return usd(terms.feeAmount);
  if (terms.feeType === 'percent') return `${terms.feeAmount}%`;
  return 'No fee';
}

export function usd(n: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n || 0);
}

function isFeeType(v: unknown): v is FeeType {
  return v === 'none' || v === 'flat' || v === 'percent';
}

function isFeePayer(v: unknown): v is FeePayer {
  return v === 'client' || v === 'carrier' || v === 'company';
}

/**
 * Checks one list as saved from Settings. Returns the cleaned list, or the
 * sentence to show when something is wrong. Run in the panel before saving and
 * again in `PUT /api/app-settings`, which is where it counts.
 */
export function validatePaymentMethods(raw: unknown): { methods: PaymentMethod[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: 'The list of payment methods is missing.' };
  if (raw.length > MAX_PAYMENT_METHODS) {
    return { error: `Keep it to ${MAX_PAYMENT_METHODS} payment methods or fewer.` };
  }
  const seenNames = new Set<string>();
  const seenIds = new Set<string>();
  const methods: PaymentMethod[] = [];
  for (const entry of raw) {
    const e = (entry ?? {}) as Record<string, unknown>;
    const name = typeof e.name === 'string' ? e.name.trim() : '';
    if (!name) return { error: 'Every payment method needs a name.' };
    if (name.length > MAX_NAME) return { error: `"${name.slice(0, 20)}…" is too long — ${MAX_NAME} characters at most.` };
    // Two options called "Zelle" would be two lines nobody can tell apart in
    // the order form's dropdown.
    const key = name.toLowerCase();
    if (seenNames.has(key)) return { error: `"${name}" is listed twice.` };
    seenNames.add(key);

    const id = typeof e.id === 'string' ? e.id : '';
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || seenIds.has(id)) {
      return { error: `"${name}" has no usable id. Remove it and add it again.` };
    }
    seenIds.add(id);

    if (!isFeeType(e.feeType)) return { error: `"${name}" has an unknown fee type.` };
    if (!isFeePayer(e.feePayer)) return { error: `"${name}" needs somebody to pay its fee.` };
    const amount = e.feeType === 'none' ? 0 : Number(e.feeAmount);
    if (!Number.isFinite(amount) || amount < 0) return { error: `"${name}" has a fee that is not a number.` };
    if (e.feeType === 'percent' && amount > 100) return { error: `"${name}" has a fee over 100%.` };

    const method: PaymentMethod = {
      id,
      name,
      feeType: e.feeType,
      feeAmount: Math.round(amount * 100) / 100,
      feePayer: e.feePayer,
    };
    // Kept only as a valid key; whether it belongs on this list, and only
    // once, is validateClientPaymentMethods()'s question.
    if (isBuiltInClientMethod(e.builtIn)) method.builtIn = e.builtIn;
    methods.push(method);
  }
  return { methods };
}

/**
 * validatePaymentMethods() for the client's list, which must still hold every
 * built-in method under its own name. A save that dropped one is refused
 * rather than quietly put back, so a browser that somehow sent less than the
 * whole list learns about it. Run in the panel and in `PUT /api/app-settings`.
 */
export function validateClientPaymentMethods(raw: unknown): { methods: PaymentMethod[] } | { error: string } {
  const checked = validatePaymentMethods(raw);
  if ('error' in checked) return checked;
  for (const b of BUILT_IN_CLIENT_METHODS) {
    const marked = checked.methods.filter((m) => m.builtIn === b.key);
    if (marked.length === 0) return { error: `${b.name} is built into TTMS and cannot be removed.` };
    if (marked.length > 1) return { error: `${b.name} is listed twice.` };
    if (marked[0].name !== b.name) return { error: `${b.name} is built into TTMS and cannot be renamed.` };
  }
  return { methods: withBuiltInClientMethods(checked.methods) };
}

/** The checker each side's list is saved through. */
export function validateSideMethods(side: PaymentSide, raw: unknown) {
  if (side === 'client') return validateClientPaymentMethods(raw);
  const checked = validatePaymentMethods(raw);
  // Built-in keys mean something only on the client's list.
  return 'error' in checked ? checked : { methods: checked.methods.map(({ builtIn: _drop, ...m }) => m) };
}

/**
 * The stored list, with anything unusable dropped rather than refusing the
 * whole thing — one entry mangled by hand in the Console should not empty
 * every order form's dropdown.
 */
export function readPaymentMethods(raw: unknown): PaymentMethod[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const checked = validatePaymentMethods([entry]);
    return 'methods' in checked ? checked.methods : [];
  });
}

/** The client's stored list, with the built-in methods filled in. */
export function readClientPaymentMethods(raw: unknown): PaymentMethod[] {
  return withBuiltInClientMethods(readPaymentMethods(raw));
}

/** What a percentage fee on each side is taken of. */
export function feeBase(side: PaymentSide, money: { agreedRate: number; carrierPay: number; brokerFee: number }): number {
  if (side === 'client') return money.agreedRate || 0;
  if (side === 'carrier') return money.carrierPay || 0;
  return money.brokerFee || 0;
}

/**
 * BATS's "complex payment terms": for a load where the money does not simply
 * go client -> us -> carrier, each leg is written down. Typical shapes:
 *
 * - all through us: client pays us the rate, we pay the carrier;
 * - COD: client pays the carrier everything, the carrier pays us our fee;
 * - deposit: client pays us the fee now and the carrier the rest on delivery.
 *
 * Each amount is null when left blank, which counts as nothing moving on that
 * leg. When complex terms are on they replace the carrier pay terms and the
 * broker fee terms, the same as in BATS.
 */
export interface ComplexTerms {
  enabled: boolean;
  customerPaysBroker: number | null;
  /** A second payment from the client to us — a balance after a deposit. */
  customerPaysBroker2: number | null;
  customerPaysCarrier: number | null;
  carrierPaysBroker: number | null;
  brokerPaysCarrier: number | null;
  /**
   * How and when each leg is paid, for the legs where somebody said
   * (2026-12-07). A deposit by wire before pickup and the balance by check on
   * delivery are two different promises, and the one load-wide Client Payment
   * Method could not tell them apart. Absent on every load before then, and
   * for any leg left blank — absent, not empty, so a load nobody touched
   * fingerprints and diffs exactly as it did. See cleanComplexTerms().
   */
  legTerms?: Partial<Record<ComplexLeg, LegTerms>>;
}

/** When one leg of complex terms is due. */
export type PaymentWhen = 'before_pickup' | 'at_pickup' | 'on_delivery' | 'days_after_delivery' | 'on_date';

export const PAYMENT_WHENS: PaymentWhen[] = ['before_pickup', 'at_pickup', 'on_delivery', 'days_after_delivery', 'on_date'];

/** The dropdown's words. What prints on the SA is legWhenWords(). */
export const PAYMENT_WHEN_LABEL: Record<PaymentWhen, string> = {
  before_pickup:       'Before pickup',
  at_pickup:           'At pickup',
  on_delivery:         'On delivery',
  days_after_delivery: 'Days after delivery',
  on_date:             'By a date',
};

/**
 * One leg's method and timing. Every key optional: a broker may know the
 * method and not the day, or the other way round.
 *
 * The method is a copy of the option as it was picked, fee and all, like
 * OrderPaymentTerms and for the same reason: an admin raising a card fee next
 * month must not reprice a load already booked. Its fee is taken of this
 * leg's amount — see clientFeesOn() in clientFees.ts.
 */
export interface LegTerms {
  methodId?: string;
  methodName?: string;
  /** Copied with the method; absent with it. */
  feeType?: FeeType;
  feeAmount?: number;
  feePayer?: FeePayer;
  when?: PaymentWhen;
  /** For `days_after_delivery`: 1–365. */
  days?: number;
  /** For `on_date`: YYYY-MM-DD. */
  date?: string;
}

/**
 * Which Settings list a leg's method is picked from — the list for whoever
 * receives the money, as the plain terms already work: the client's methods
 * for what the client pays, Carrier Pay Terms for what reaches the carrier
 * from us, Broker Fee Terms for what reaches us from the carrier.
 */
export const LEG_METHOD_SIDE: Record<ComplexLeg, PaymentSide> = {
  customerPaysBroker:  'client',
  customerPaysBroker2: 'client',
  customerPaysCarrier: 'client',
  carrierPaysBroker:   'brokerFee',
  brokerPaysCarrier:   'carrier',
};

const MAX_LEG_DAYS = 365;

function isPaymentWhen(v: unknown): v is PaymentWhen {
  return typeof v === 'string' && (PAYMENT_WHENS as string[]).includes(v);
}

/** One leg's terms as they may be stored, or null when nothing usable is left. */
function cleanLegTerms(raw: unknown): LegTerms | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, unknown>;
  const out: LegTerms = {};
  const name = typeof e.methodName === 'string' ? e.methodName.trim().slice(0, MAX_NAME) : '';
  const id = typeof e.methodId === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(e.methodId) ? e.methodId : '';
  if (name) {
    if (id) out.methodId = id;
    out.methodName = name;
    // The fee rides with the method or not at all: a fee with no method
    // would print as a charge for nothing.
    const amount = Number(e.feeAmount);
    if (isFeeType(e.feeType) && e.feeType !== 'none' && isFeePayer(e.feePayer)
      && Number.isFinite(amount) && amount > 0 && !(e.feeType === 'percent' && amount > 100)) {
      out.feeType = e.feeType;
      out.feeAmount = Math.round(amount * 100) / 100;
      out.feePayer = e.feePayer;
    }
  }
  if (isPaymentWhen(e.when)) {
    if (e.when === 'days_after_delivery') {
      const days = Math.round(Number(e.days));
      // "Days after delivery" with no number says nothing; keep the leg's
      // method and drop the half-answer rather than print "within 0 days".
      if (Number.isFinite(days) && days >= 1 && days <= MAX_LEG_DAYS) {
        out.when = e.when;
        out.days = days;
      }
    } else if (e.when === 'on_date') {
      if (typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date)) {
        out.when = e.when;
        out.date = e.date;
      }
    } else {
      out.when = e.when;
    }
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Complex terms as they may be saved. Only `legTerms` is rebuilt: the amounts
 * and `enabled` pass through as they always have, so a save of a load that
 * never had leg terms is byte-for-byte what it was before this existed and
 * reads as no change. Terms on a leg with no money on it are dropped — a
 * "Wire, before pickup" left behind on an emptied box would print nowhere and
 * come back the day somebody types an amount there again.
 *
 * Run by the form before saving and by updateOrderAsCaller() /
 * createOrderAsCaller(), which is where it counts: the route takes whatever
 * JSON it is sent.
 */
export function cleanComplexTerms(raw: unknown): ComplexTerms | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = { ...(raw as ComplexTerms) };
  const given = (t.legTerms ?? {}) as Record<string, unknown>;
  const kept: Partial<Record<ComplexLeg, LegTerms>> = {};
  for (const leg of COMPLEX_LEGS) {
    if (!((Number(t[leg]) || 0) > 0)) continue;
    const clean = cleanLegTerms(given[leg]);
    if (clean) kept[leg] = clean;
  }
  if (Object.keys(kept).length) t.legTerms = kept;
  else delete t.legTerms;
  return t;
}

/**
 * When a leg is due, as the client reads it — "Within 30 days of delivery",
 * "By March 4, 2026". Spelled out on purpose: the SA leaves the company, and
 * a slashed date is two different days depending on the reader (see the
 * Conventions note in CLAUDE.md). Null when nobody said.
 */
export function legWhenWords(t: LegTerms | null | undefined): string | null {
  if (!t?.when) return null;
  if (t.when === 'days_after_delivery') {
    return t.days ? `Within ${t.days} day${t.days === 1 ? '' : 's'} of delivery` : null;
  }
  if (t.when === 'on_date') {
    if (!t.date) return null;
    const [y, m, d] = t.date.split('-').map(Number);
    // Built at UTC midnight and read back in UTC, or it lands a day early in
    // the Americas — the trap formatCalendarDate() describes.
    return `By ${new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
      month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
    })}`;
  }
  return PAYMENT_WHEN_LABEL[t.when];
}

/** The leg's own method as fee terms, or null when the leg names no method. */
export function legFeeTerms(t: LegTerms | null | undefined): OrderPaymentTerms | null {
  if (!t?.methodName) return null;
  return {
    methodId: t.methodId ?? '',
    methodName: t.methodName,
    feeType: t.feeType ?? 'none',
    feeAmount: t.feeAmount ?? 0,
    feePayer: t.feePayer ?? 'client',
  };
}

/** "Wire · Before pickup" — the leg's method and timing on one line, or null. */
export function legTermsLine(t: LegTerms | null | undefined): string | null {
  const bits = [t?.methodName, legWhenWords(t)].filter(Boolean);
  return bits.length ? bits.join(' · ') : null;
}

export const COMPLEX_LEGS = [
  'customerPaysBroker', 'customerPaysBroker2', 'customerPaysCarrier', 'carrierPaysBroker', 'brokerPaysCarrier',
] as const;

export type ComplexLeg = typeof COMPLEX_LEGS[number];

export const COMPLEX_LEG_LABEL: Record<ComplexLeg, string> = {
  customerPaysBroker:  'Customer Pays Broker',
  customerPaysBroker2: 'Customer To Broker 2nd Payment',
  customerPaysCarrier: 'Customer Pays Carrier',
  carrierPaysBroker:   'Carrier Pays Broker',
  brokerPaysCarrier:   'Broker Pays Carrier',
};

export function blankComplexTerms(): ComplexTerms {
  return {
    enabled: false,
    customerPaysBroker: null, customerPaysBroker2: null, customerPaysCarrier: null,
    carrierPaysBroker: null, brokerPaysCarrier: null,
  };
}

/**
 * What the carrier ends up with once every leg has moved: what it is paid
 * directly or through us, less anything it hands on to us. Compared with
 * carrier pay by ComplexBalance.
 */
export function carrierReceives(t: ComplexTerms): number {
  return round2((t.customerPaysCarrier ?? 0) + (t.brokerPaysCarrier ?? 0) - (t.carrierPaysBroker ?? 0));
}

/**
 * The same for TTL: everything that reaches us, less what we pass on to the
 * carrier. A load paid wholly through us (client pays us the rate, we pay the
 * carrier its share) leaves us exactly the broker fee plus any service money
 * we handle — brokerServiceShares() in order.ts.
 */
export function brokerKeeps(t: ComplexTerms): number {
  return round2((t.customerPaysBroker ?? 0) + (t.customerPaysBroker2 ?? 0)
    + (t.carrierPaysBroker ?? 0) - (t.brokerPaysCarrier ?? 0));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Dollars per mile, or null when there is no distance to divide by. Shown in
 * the Price and Terms header the way BATS shows "Total PPM".
 */
export function perMile(amount: number, miles: number | null | undefined): number | null {
  if (!miles || miles <= 0) return null;
  return round2((amount || 0) / miles);
}
