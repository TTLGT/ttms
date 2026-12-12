'use client';

import { CircleCheck, TriangleAlert } from 'lucide-react';
import {
  COMPLEX_LEG_LABEL, brokerKeeps, carrierReceives,
  type ComplexTerms, type OrderPaymentTerms,
} from '@/types/paymentMethod';
import { absorbedFees, clientFeesOn, feesTotal, type ClientFee } from '@/types/clientFees';

const usd = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);
const round2 = (n: number) => Math.round(n * 100) / 100;

/** What the client's parts add up to, before any fee. */
export function clientPaysInParts(t: ComplexTerms): number {
  return round2((t.customerPaysBroker ?? 0) + (t.customerPaysBroker2 ?? 0) + (t.customerPaysCarrier ?? 0));
}

/**
 * Whether a complex load's payments add up — for the client, the carrier and
 * TTL (2026-12-11). Shared by the order form and the order page so the two
 * never say different things.
 *
 * It replaced two boxes reading "Remaining Carrier Pay: $0.00" and
 * "Remaining Broker Fee: $0.00". Zero was the good answer, but "no broker fee
 * remaining" reads as "we made nothing", so a correct load looked broken. Each
 * side now says what it ends up with, what it should, and in words whether
 * that is right.
 *
 * - **The client** is checked against the price before payment fees: the
 *   parts are typed without fees, and each fee is worked out on its part
 *   (clientFeesOn()). The line under it says what the client hands over in
 *   all, fees included, which is what the SA prints part by part.
 * - **TTL** should keep the broker fee plus the service money it handles
 *   (brokerServiceShares()): before, a crane TTL hires read as $500
 *   collected too much, when that $500 is owed to the crane company.
 * - A fee TTL or the carrier absorbs (absorbedFees()) is shown under that
 *   side as money it will not see, never as an imbalance: the split was
 *   agreed before the fee.
 */
export default function ComplexBalance({
  terms, subtotal, carrierPay, brokerFee, payOut, payOutLabels, margin, clientPayment,
}: {
  terms: ComplexTerms;
  /** The price before payment fees — what the client's parts should add up to. */
  subtotal: number;
  /** The carrier's whole pay, services it arranges included. */
  carrierPay: number;
  brokerFee: number;
  /** The client's price for services TTL arranges — paid on to whoever does them. */
  payOut: number;
  payOutLabels: string[];
  /** The part of the broker fee kept (or, below zero, given up) on services the carrier arranges. */
  margin: number;
  /** The load-wide method a client part without its own falls back to. */
  clientPayment: OrderPaymentTerms | null | undefined;
}) {
  // `brokerFee` is the whole fee, what TTL keeps on carrier-arranged
  // services included (serviceMargin()), so only the money TTL pays on is
  // added. `margin` only names the part of the fee that came from services.
  const ttlShould = round2(brokerFee + payOut);
  let ttlNote = margin
    ? `${usd(brokerFee)} broker fee (${margin > 0 ? `includes ${usd(margin)}` : `less ${usd(-margin)}`} on services the carrier arranges)`
    : 'the broker fee';
  if (payOut) {
    ttlNote = `${margin ? ttlNote : `${usd(brokerFee)} broker fee`} + ${usd(payOut)} TTL pays on for ${payOutLabels.join(', ') || 'services it arranges'}`;
  }

  const clientFees = clientFeesOn({ subtotal: 0, clientPayment, complexTerms: terms });
  const clientFeeSum = feesTotal(clientFees);
  const parts = clientPaysInParts(terms);
  const absorbed = absorbedFees(terms, clientPayment);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
      <div className="sm:col-span-2">
        <Side title={`Client pays ${usd(parts)}`} gets={parts} should={round2(subtotal)}
          shouldLine={`Should pay ${usd(round2(subtotal))} — the Total Tariff before payment fees`}
          extra={clientFeeSum > 0
            ? `+ ${usd(clientFeeSum)} in payment fees on top (${feeList(clientFees)}) = ${usd(round2(parts + clientFeeSum))} the client hands over in all.`
            : null} />
      </div>
      <Side title={`Carrier gets ${usd(carrierReceives(terms))}`} gets={carrierReceives(terms)} should={round2(carrierPay)}
        shouldLine={`Should get ${usd(round2(carrierPay))} — Carrier Pay`}
        extra={afterFees('the carrier', carrierReceives(terms), absorbed.carrier)} />
      <Side title={`TTL keeps ${usd(brokerKeeps(terms))}`} gets={brokerKeeps(terms)} should={ttlShould}
        shouldLine={`Should keep ${usd(ttlShould)} — ${ttlNote}`}
        extra={afterFees('TTL', brokerKeeps(terms), absorbed.company)} />
    </div>
  );
}

/** "PayPal on Customer Pays Broker $127.00, …" */
function feeList(fees: ClientFee[]): string {
  return fees.map((f) => `${usd(f.amount)} ${f.methodName}${f.leg ? ` on ${COMPLEX_LEG_LABEL[f.leg]}` : ''}`).join(', ');
}

function afterFees(who: string, gets: number, fees: ClientFee[]): string | null {
  if (!fees.length) return null;
  const sum = feesTotal(fees);
  return `${who === 'TTL' ? 'TTL pays' : 'The carrier pays'} ${feeList(fees)} in fees, so ${usd(round2(gets - sum))} actually reaches ${who}.`;
}

function Side({ title, gets, should, shouldLine, extra }: {
  title: string;
  gets: number;
  should: number;
  shouldLine: string;
  extra: string | null;
}) {
  const diff = round2(gets - should);
  const ok = diff === 0;
  return (
    <div className={`h-full rounded-lg border px-3 py-2.5 ${ok
      ? 'border-green-200 bg-green-50 text-green-800'
      : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          {ok ? <CircleCheck className="h-4 w-4" /> : <TriangleAlert className="h-4 w-4" />}
          {title}
        </span>
        <span data-es className="text-xs font-semibold whitespace-nowrap">
          {ok ? 'Balanced' : diff < 0 ? `${usd(-diff)} short` : `${usd(diff)} too much`}
        </span>
      </div>
      <p className="mt-1 text-xs opacity-90">
        {shouldLine}.
        {!ok && (diff < 0 ? ' Add a payment below, or check the amounts.' : ' The payments below add up to more than that.')}
      </p>
      {extra && <p className="mt-1 text-xs opacity-90">{extra}</p>}
    </div>
  );
}
