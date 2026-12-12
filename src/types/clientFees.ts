import {
  COMPLEX_LEGS,
  LEG_METHOD_SIDE,
  feeRateLabel,
  legFeeTerms,
  paymentFee,
} from './paymentMethod';
import type { ComplexLeg, ComplexTerms, OrderPaymentTerms } from './paymentMethod';

/**
 * Payment-method fees the client pays — a card surcharge, a wire fee — and
 * where they go (2026-12-07). The single definition: the order form, the
 * order page, the client's SA and the invoice all ask this file.
 *
 * Each load says one of two things about them (`clientFeeMode` on the order):
 *
 * - `additional` — **charged on top**. The Total Tariff stays the price of the
 *   move; each fee is listed on the SA and invoice with the method that causes
 *   it, and a total with fees. This is how the SA already showed a fee before
 *   this existed, so it is what an order with no `clientFeeMode` reads as —
 *   no load's paperwork moved when this shipped.
 * - `included` — **folded into the Total Tariff**. The form adds the fees to
 *   the rate it saves, and nothing the client sees mentions a fee: the
 *   Freight Transportation line (worked out as the rate less the services)
 *   absorbs it, and each part of a complex load prints with its fee in it.
 *
 * Only fees whose payer is the client count. A fee the carrier or TTL pays
 * changes nothing the client pays, so it never reaches their total — the same
 * rule clientPaymentDetails() always had.
 */
export type ClientFeeMode = 'included' | 'additional';

export const CLIENT_FEE_MODES: ClientFeeMode[] = ['additional', 'included'];

export const CLIENT_FEE_MODE_LABEL: Record<ClientFeeMode, string> = {
  additional: 'Charged on top',
  included: 'Included in the Total Tariff',
};

export function isClientFeeMode(v: unknown): v is ClientFeeMode {
  return v === 'included' || v === 'additional';
}

/** Absent is `additional` — see the header. */
export function feeModeOf(o: { clientFeeMode?: unknown } | null | undefined): ClientFeeMode {
  return o?.clientFeeMode === 'included' ? 'included' : 'additional';
}

export interface ClientFee {
  /** The complex leg it is charged on, or null for the load-wide method. */
  leg: ComplexLeg | null;
  /** What causes it — the method's name, as the SA names the reason. */
  methodName: string;
  /** "3%" or "$25.00" — the fee as the option defines it. */
  rateLabel: string;
  percent: boolean;
  /** What a percentage is taken of. */
  base: number;
  amount: number;
}

/** The client's legs of complex terms, in COMPLEX_LEGS order. */
export const CLIENT_LEGS: ComplexLeg[] = COMPLEX_LEGS.filter((l) => LEG_METHOD_SIDE[l] === 'client');

function chargeable(t: OrderPaymentTerms | null | undefined): t is OrderPaymentTerms {
  return Boolean(t && t.feeType !== 'none' && t.feePayer === 'client');
}

/**
 * The client's fees, given the price **before** fees (`subtotal`).
 *
 * - Complex terms on: one fee per client leg with money on it, from the
 *   leg's own method when it names one, else from the Client Payment
 *   Method — each taken of that leg's amount, so a 3% card deposit of $500
 *   costs $15 whatever the rest of the load is paid by. `subtotal` is unused.
 * - Otherwise: the Client Payment Method's fee, taken of `subtotal`.
 */
export function clientFeesOn(input: {
  subtotal: number;
  clientPayment?: OrderPaymentTerms | null;
  complexTerms?: ComplexTerms | null;
}): ClientFee[] {
  const complex = input.complexTerms?.enabled ? input.complexTerms : null;
  const fees: ClientFee[] = [];
  const add = (leg: ComplexLeg | null, t: OrderPaymentTerms, base: number) => {
    const amount = paymentFee(t, base);
    if (amount > 0) {
      fees.push({ leg, methodName: t.methodName, rateLabel: feeRateLabel(t), percent: t.feeType === 'percent', base, amount });
    }
  };
  if (complex) {
    for (const leg of CLIENT_LEGS) {
      const base = Number(complex[leg]) || 0;
      if (base <= 0) continue;
      const t = legFeeTerms(complex.legTerms?.[leg]) ?? input.clientPayment ?? null;
      if (chargeable(t)) add(leg, t, base);
    }
  } else if (chargeable(input.clientPayment)) {
    add(null, input.clientPayment, input.subtotal || 0);
  }
  return fees;
}

export function feesTotal(fees: readonly ClientFee[]): number {
  return Math.round(fees.reduce((s, f) => s + f.amount, 0) * 100) / 100;
}

type FeeOrder = {
  agreedRate?: unknown;
  clientPayment?: OrderPaymentTerms | null;
  complexTerms?: ComplexTerms | null;
  clientFeeMode?: unknown;
};

/**
 * The price before fees, read back off a saved order. Charged on top, that is
 * the Total Tariff itself. Included, the fees are taken back out: a complex
 * load's fees do not depend on the subtotal, and a plain one's percentage is
 * undone exactly (rate = subtotal × (1 + p)), so nothing needs storing.
 */
export function subtotalOf(o: FeeOrder): number {
  const rate = Number(o.agreedRate) || 0;
  if (feeModeOf(o) === 'additional') return rate;
  if (o.complexTerms?.enabled) {
    return Math.round((rate - feesTotal(clientFeesOn({ subtotal: 0, ...o }))) * 100) / 100;
  }
  const t = o.clientPayment;
  if (!chargeable(t)) return rate;
  const before = t.feeType === 'flat' ? rate - t.feeAmount : rate / (1 + t.feeAmount / 100);
  return Math.max(0, Math.round(before * 100) / 100);
}

/** The client's fees on a saved order. */
export function clientFeesOf(o: FeeOrder): ClientFee[] {
  return clientFeesOn({ subtotal: subtotalOf(o), clientPayment: o.clientPayment, complexTerms: o.complexTerms });
}

/**
 * The fee lines printed when fees are charged on top — on the SA's Made up of
 * list and the invoice. Empty when they are included, or there are none.
 * The label is the reason: "Card fee (3% of $500.00)".
 */
export function addedFeeLines(o: FeeOrder, partLabel?: (leg: ComplexLeg) => string): { label: string; amount: number }[] {
  if (feeModeOf(o) !== 'additional') return [];
  return clientFeesOf(o).map((f) => ({ label: feeLabel(f, partLabel), amount: f.amount }));
}

export function feeLabel(f: ClientFee, partLabel?: (leg: ComplexLeg) => string): string {
  const of = f.percent ? ` (${f.rateLabel} of ${usdPlain(f.base)})` : '';
  const on = f.leg && partLabel ? ` on ${partLabel(f.leg)}` : '';
  return `${f.methodName} fee${of}${on}`;
}

function usdPlain(n: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n || 0);
}

/**
 * Fees on a complex load that the client does not pay (2026-12-11): a leg
 * whose method's fee TTL or the carrier absorbs. They move nothing the
 * client pays, so the SA never shows them, but they come out of what that
 * side ends up with — a $127 PayPal fee TTL absorbs leaves a $600 fee at
 * $473. ComplexBalance shows them under each side; they never make a side
 * read as unbalanced, because the deal was agreed before the fee.
 *
 * A client leg with no method of its own uses the Client Payment Method,
 * the same fallback clientFeesOn() uses.
 */
export function absorbedFees(
  complex: ComplexTerms,
  clientPayment: OrderPaymentTerms | null | undefined,
): { company: ClientFee[]; carrier: ClientFee[] } {
  const out: { company: ClientFee[]; carrier: ClientFee[] } = { company: [], carrier: [] };
  for (const leg of COMPLEX_LEGS) {
    const base = Number(complex[leg]) || 0;
    if (base <= 0) continue;
    const own = legFeeTerms(complex.legTerms?.[leg]);
    const t = own ?? (LEG_METHOD_SIDE[leg] === 'client' ? clientPayment ?? null : null);
    if (!t || t.feeType === 'none' || t.feePayer === 'client') continue;
    const amount = paymentFee(t, base);
    if (amount <= 0) continue;
    out[t.feePayer].push({ leg, methodName: t.methodName, rateLabel: feeRateLabel(t), percent: t.feeType === 'percent', base, amount });
  }
  return out;
}
