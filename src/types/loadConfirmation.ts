import { feeRateLabel, legFeeTerms, legTermsLine, paymentFee, usd } from './paymentMethod';
import { CLIENT_LEGS, clientFeesOf, feeModeOf, feesTotal } from './clientFees';
import type { ComplexLeg, ComplexTerms, OrderPaymentTerms } from './paymentMethod';

/**
 * What the client's load confirmation shows beyond the one-line lane: every
 * stop with its address, the freight line by line, and how the client pays.
 *
 * Copied onto the signing token when the agreement is sent, pre-formatted, and
 * never read back from the order — the same reason the rest of the token is a
 * snapshot: what the client signed must not shift if the order is edited
 * afterwards. Every field is optional on the page, because tokens sent before
 * these existed have none of them.
 */

export interface ConfirmationStop {
  kind: 'pickup' | 'delivery';
  /** The facility. Empty for a stop typed in with no party. */
  name: string;
  street: string;
  /** "Dallas, TX 75201". */
  place: string;
  /** "March 4 – 6, 2026", or '' when no date was given. */
  dates: string;
}

export interface ConfirmationFreight {
  description: string;
  quantity: string;
  dimensions: string;
  weight: string;
  /**
   * "2006 Kenworth W900 · Gray · Semi truck · Operable" — the line's
   * vehicleSummary(), present only when the line is a vehicle. Absent rather
   * than '' so a line that is not one fingerprints exactly as it did before
   * these existed; see confirmationFreight().
   */
  vehicle?: string;
  /** Present only when one was entered. */
  vin?: string;
}

export interface ConfirmationPayment {
  /** How the client pays us — the order's chosen option. Null when none was chosen. */
  method: string | null;
  /**
   * The fee the client pays for that option, written out — the reason and
   * the amount. Null when there is none for them, when fees are included in
   * the Total Tariff, and on a complex load, whose fees are on each part.
   */
  fee: string | null;
  /**
   * For a load paid in more than one part: the client's parts only. `terms`
   * is how and when that part is paid ("Wire · Before pickup"), and `fee` the
   * fee charged on top of it ("+ $15.00 Card fee (3%)") — each present only
   * when there is one, so a link sent before 2026-12-07, or a load with
   * neither, fingerprints exactly as it did (sectionHashes hashes this).
   */
  parts: { label: string; amount: string; terms?: string; fee?: string }[];
}

/** The client's parts of complex terms, as the SA names them. */
export const CLIENT_PART_LABEL: Partial<Record<ComplexLeg, string>> = {
  customerPaysBroker:  'Payment to Total Transport Logistics',
  customerPaysBroker2: 'Second payment to Total Transport Logistics',
  customerPaysCarrier: 'Paid by you directly to the carrier',
};

/** The same parts inside a sentence — "Card fee (3% of $500.00) on the first payment". */
export const CLIENT_PART_IN_SENTENCE: Partial<Record<ComplexLeg, string>> = {
  customerPaysBroker:  'the first payment',
  customerPaysBroker2: 'the second payment',
  customerPaysCarrier: 'the payment to the carrier',
};

/**
 * The client's side of the money, and only that.
 *
 * The order's payment block mixes both sides — carrier pay terms, broker fee
 * terms, "carrier pays broker" — and none of that is the client's business;
 * carrier pay in particular is our margin. So this is a list of what to
 * include, not of what to leave out: a new field on the order stays off the
 * client's page until somebody decides it belongs there.
 *
 * `specialTerms` is deliberately absent. It is free text shared between both
 * sides of the load and is regularly about the carrier ("quick pay 2%"), so
 * nothing guarantees it is fit for the client to read.
 *
 * Fees follow `clientFeeMode` — see clientFees.ts. Charged on top, each is
 * named with the method that causes it; included, none is mentioned and a
 * part prints with its fee already in it. A fee the carrier or TTL absorbs is
 * never shown: it changes nothing the client pays.
 */
export function clientPaymentDetails(order: {
  agreedRate?: number;
  clientPayment?: OrderPaymentTerms | null;
  complexTerms?: ComplexTerms | null;
  clientFeeMode?: unknown;
}): ConfirmationPayment {
  const t = order.clientPayment ?? null;
  const complex = order.complexTerms?.enabled ? order.complexTerms : null;
  const onTop = feeModeOf(order) === 'additional';

  // A plain load charged on top is worded exactly as before 2026-12-07, so
  // every SA already out fingerprints the same and nothing is held for it.
  let fee: string | null = null;
  if (!complex && onTop && t && t.feeType !== 'none' && t.feePayer === 'client') {
    const amount = paymentFee(t, order.agreedRate ?? 0);
    fee = t.feeType === 'percent'
      ? `${feeRateLabel(t)} ${t.methodName} fee (${usd(amount)}), paid by you`
      : `${t.methodName} fee of ${usd(amount)}, paid by you`;
  }

  const parts: ConfirmationPayment['parts'] = [];
  if (complex) {
    const fees = clientFeesOf(order);
    for (const leg of CLIENT_LEGS) {
      const label = CLIENT_PART_LABEL[leg]!;
      const amount = Number(complex[leg]) || 0;
      if (amount <= 0) continue;
      const legFee = fees.find((f) => f.leg === leg)?.amount ?? 0;
      const part: ConfirmationPayment['parts'][number] = {
        label,
        // Included, the part is what the client actually hands over.
        amount: usd(onTop ? amount : amount + legFee),
      };
      const terms = legTermsLine(complex.legTerms?.[leg]);
      if (terms) part.terms = terms;
      const f = fees.find((x) => x.leg === leg);
      if (onTop && f) part.fee = `+ ${usd(f.amount)} ${f.methodName} fee${f.percent ? ` (${f.rateLabel})` : ''}`;
      parts.push(part);
    }
  }

  return { method: t?.methodName || null, fee, parts };
}

/** The carrier's parts of complex terms, as the Dispatch Sheet names them. */
export const CARRIER_PART_LABEL: Partial<Record<ComplexLeg, string>> = {
  customerPaysCarrier: 'Collected by you from the customer',
  brokerPaysCarrier:   'Paid to you by Total Transport Logistics',
  carrierPaysBroker:   'Paid by you to Total Transport Logistics',
};

const CARRIER_LEGS: ComplexLeg[] = ['customerPaysCarrier', 'brokerPaysCarrier', 'carrierPaysBroker'];

/**
 * The carrier's side of the money, for the Dispatch Sheet (2026-12-07) —
 * the mirror of clientPaymentDetails(), and a list of what to include for the
 * same reason: nothing about the client's rate, our fee, or what the client
 * pays us may reach the carrier.
 *
 * - A plain load: Carrier Pay Terms, and its fee when the carrier pays it
 *   (a quick-pay discount), taken of the carrier pay.
 * - Complex terms: the legs that touch the carrier, each with its method,
 *   timing and any fee the carrier pays. On money the carrier collects from
 *   the customer, a fee the customer pays on top is said too, because the
 *   driver is the one holding out a hand for it.
 *
 * Every key optional on the link: carrier links sent before this carry none.
 */
export function carrierPaymentDetails(order: {
  carrierPay?: number;
  agreedRate?: number;
  carrierPayment?: OrderPaymentTerms | null;
  clientPayment?: OrderPaymentTerms | null;
  complexTerms?: ComplexTerms | null;
  clientFeeMode?: unknown;
}): ConfirmationPayment {
  const complex = order.complexTerms?.enabled ? order.complexTerms : null;
  if (!complex) {
    const t = order.carrierPayment ?? null;
    let fee: string | null = null;
    if (t && t.feeType !== 'none' && t.feePayer === 'carrier') {
      const amount = paymentFee(t, order.carrierPay ?? 0);
      fee = t.feeType === 'percent'
        ? `${feeRateLabel(t)} ${t.methodName} fee (${usd(amount)}), paid by you`
        : `${t.methodName} fee of ${usd(amount)}, paid by you`;
    }
    return { method: t?.methodName || null, fee, parts: [] };
  }

  const clientFees = clientFeesOf(order);
  const parts: ConfirmationPayment['parts'] = [];
  for (const leg of CARRIER_LEGS) {
    const amount = Number(complex[leg]) || 0;
    if (amount <= 0) continue;
    const lt = complex.legTerms?.[leg];
    const part: ConfirmationPayment['parts'][number] = { label: CARRIER_PART_LABEL[leg]!, amount: usd(amount) };
    const terms = legTermsLine(lt);
    if (terms) part.terms = terms;
    const own = legFeeTerms(lt);
    if (own && own.feeType !== 'none' && own.feePayer === 'carrier') {
      part.fee = `− ${usd(paymentFee(own, amount))} ${own.methodName} fee${own.feeType === 'percent' ? ` (${feeRateLabel(own)})` : ''}, paid by you`;
    } else if (leg === 'customerPaysCarrier') {
      const cf = clientFees.find((f) => f.leg === leg);
      if (cf) part.fee = `+ ${usd(cf.amount)} ${cf.methodName} fee, paid by the customer`;
    }
    parts.push(part);
  }
  return { method: null, fee: null, parts };
}

/** Whether a carrier payment block says anything at all. */
export function saysAnything(p: ConfirmationPayment | null | undefined): boolean {
  return Boolean(p && (p.method || p.fee || p.parts.length));
}

/**
 * What the client pays in all when fees are charged on top — the Total
 * Tariff plus every fee — or null when there is nothing on top. Printed under
 * the payment block, and on the invoice as its total due.
 */
export function totalWithFees(order: Parameters<typeof clientFeesOf>[0]): number | null {
  if (feeModeOf(order) !== 'additional') return null;
  const extra = feesTotal(clientFeesOf(order));
  return extra > 0 ? Math.round(((Number(order.agreedRate) || 0) + extra) * 100) / 100 : null;
}
