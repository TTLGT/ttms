'use client';

import { useEffect, useState } from 'react';
import MoneyInput from '@/components/MoneyInput';
import PaymentTermsField from '@/components/orders/PaymentTermsField';
import QuoteCalculatorDialog, { quotePrefillFromItems } from '@/components/quotes/QuoteCalculatorDialog';
import { getAppSettingsOrDefaults } from '@/lib/appSettings';
import {
  COMPLEX_LEGS,
  COMPLEX_LEG_LABEL,
  FEE_PAYERS,
  FEE_PAYER_LABEL,
  LEG_METHOD_SIDE,
  legFeeTerms,
  PAYMENT_WHENS,
  PAYMENT_WHEN_LABEL,
  blankComplexTerms,
  cleanComplexTerms,
  feeBase,
  feeRateLabel,
  paymentFee,
  perMile,
  usd,
} from '@/types/paymentMethod';
import type { ComplexLeg, ComplexTerms, FeePayer, LegTerms, OrderPaymentTerms, PaymentMethod, PaymentSide, PaymentWhen } from '@/types/paymentMethod';
import DateField from '@/components/DateField';
import {
  CLIENT_FEE_MODES,
  CLIENT_FEE_MODE_LABEL,
  clientFeesOn,
  feeLabel,
  feesTotal,
} from '@/types/clientFees';
import type { ClientFee, ClientFeeMode } from '@/types/clientFees';
import {
  ACCESSORIAL_LABEL,
  MAX_SERVICE_CHARGES,
  OTHER_CHARGE_SUGGESTIONS,
  SERVICE_ARRANGERS,
  SERVICE_ARRANGER_LABEL,
  isServiceArranger,
  notOurCharge,
  cleanServiceCharges,
  isPaidService,
  serviceChargesTotal,
  carrierServicesTotal,
  brokerServiceShares,
  serviceChargeLines,
  serviceMargin,
} from '@/types/order';
import ComplexBalance, { clientPaysInParts } from '@/components/orders/ComplexBalance';
import type { Accessorial, CommodityItem, Order, ServiceArranger, ServiceCharge } from '@/types/order';
import { Plus, X } from 'lucide-react';
import { Bi } from '@/components/spanish/Es';
import ProviderPicker, { type ProviderChoice } from '@/components/providers/ProviderPicker';
import { providerServiceForAccessorial } from '@/types/provider';
import { AccessorialHelp } from '@/components/orders/AccessorialsField';

const INPUT =
  'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400';

/** A charge typed by hand, while it is being edited — the label may still be blank. */
interface OtherCharge {
  label: string; amount: number | null; arrangedBy: ServiceArranger | null; provider?: ProviderChoice;
  /** What the carrier is paid for it, when the carrier arranges it — see ServiceCharge.carrierAmount. */
  carrierAmount?: number | null;
}

/** The provider fields as stored on a line: both, or neither. */
function providerFields(p: ProviderChoice | undefined): Pick<ServiceCharge, 'providerId' | 'providerName'> {
  return p?.providerId ? { providerId: p.providerId, providerName: p.providerName ?? '' } : {};
}

/** Everything in Price and Terms except the three money boxes the form already had. */
export interface PriceTerms {
  clientPayment: OrderPaymentTerms | null;
  carrierPayment: OrderPaymentTerms | null;
  brokerFeeTerms: OrderPaymentTerms | null;
  specialTerms: string;
  complexTerms: ComplexTerms;
  /**
   * Fees in the Total Tariff or on top of it — clientFees.ts. Null until
   * somebody chooses, which reads as on top and is not written, so opening
   * and saving an older load does not log a change nobody made.
   */
  clientFeeMode: ClientFeeMode | null;
  /**
   * The cost typed for each paid service, kept even while its box is
   * unticked, so unticking and re-ticking in one sitting does not lose the
   * figure. Only ticked ones are saved — see priceTermsForSave().
   */
  serviceCosts: Partial<Record<Accessorial, number | null>>;
  /** Who arranges each paid service — kept the same way as the costs. */
  serviceArrangers: Partial<Record<Accessorial, ServiceArranger | null>>;
  /** Who does the work, from the 3rd-party directory — kept the same way. */
  serviceProviders: Partial<Record<Accessorial, ProviderChoice>>;
  /**
   * What the carrier is paid for each service it arranges (2026-12-11), kept
   * the same way. Saved only on a line the carrier arranges.
   */
  serviceCarrierCosts: Partial<Record<Accessorial, number | null>>;
  otherCharges: OtherCharge[];
  /**
   * Break carrier pay down on the Dispatch Sheet — Order.carrierPayBreakdown.
   * Null until somebody ticks or unticks it, which reads as no and is not
   * written, so saving an older load logs no change nobody made.
   */
  carrierBreakdown: boolean | null;
}

export function blankPriceTerms(): PriceTerms {
  return {
    clientPayment: null,
    carrierPayment: null,
    brokerFeeTerms: null,
    specialTerms: '',
    complexTerms: blankComplexTerms(),
    clientFeeMode: null,
    serviceCosts: {},
    serviceArrangers: {},
    serviceProviders: {},
    serviceCarrierCosts: {},
    otherCharges: [],
    carrierBreakdown: null,
  };
}

export function priceTermsFromOrder(o: Partial<Order>): PriceTerms {
  const charges = cleanServiceCharges(o.serviceCharges);
  const serviceCosts: PriceTerms['serviceCosts'] = {};
  const serviceArrangers: PriceTerms['serviceArrangers'] = {};
  const serviceProviders: PriceTerms['serviceProviders'] = {};
  const serviceCarrierCosts: PriceTerms['serviceCarrierCosts'] = {};
  for (const c of charges) {
    if (c.service === 'other') continue;
    serviceCosts[c.service] = c.amount;
    // Null, not the client's price, when none was saved: a load from before
    // carrier prices existed must not gain one just by being opened and saved.
    serviceCarrierCosts[c.service] = c.carrierAmount ?? null;
    serviceArrangers[c.service] = c.arrangedBy ?? null;
    if (c.providerId) serviceProviders[c.service] = { providerId: c.providerId, providerName: c.providerName };
  }
  return {
    clientPayment: o.clientPayment ?? null,
    carrierPayment: o.carrierPayment ?? null,
    brokerFeeTerms: o.brokerFeeTerms ?? null,
    specialTerms: o.specialTerms ?? '',
    complexTerms: { ...blankComplexTerms(), ...(o.complexTerms ?? {}) },
    clientFeeMode: o.clientFeeMode ?? null,
    serviceCosts,
    serviceArrangers,
    serviceProviders,
    serviceCarrierCosts,
    otherCharges: charges.filter((c) => c.service === 'other')
      .map((c) => ({
        label: c.label ?? '', amount: c.amount, arrangedBy: c.arrangedBy ?? null,
        carrierAmount: c.carrierAmount ?? null,
        provider: c.providerId ? { providerId: c.providerId, providerName: c.providerName } : undefined,
      })),
    carrierBreakdown: typeof o.carrierPayBreakdown === 'boolean' ? o.carrierPayBreakdown : null,
  };
}

/**
 * The fields written to the order. Complex terms replace the two terms
 * dropdowns, as in BATS, so whichever set is not in use is saved as null —
 * otherwise the record would show a "COD - Cash" nobody chose alongside a
 * leg-by-leg breakdown that contradicts it.
 *
 * `accessorials` is what is ticked as the save goes out — on the order on
 * file when only this section is being saved — so a service no longer ticked
 * takes its cost with it. Paid services go in catalog order, then the typed
 * ones, so a save never reads as a change for the order alone.
 */
export function priceTermsForSave(t: PriceTerms, accessorials: readonly Accessorial[]): Pick<Order,
  'clientPayment' | 'carrierPayment' | 'brokerFeeTerms' | 'specialTerms' | 'complexTerms' | 'serviceCharges' | 'clientFeeMode'
  | 'carrierPayBreakdown'> {
  const complex = t.complexTerms.enabled;
  // A client-arranged service is always $0, whatever is left in its box.
  const priced = (by: ServiceArranger | null | undefined, amount: number | null | undefined) =>
    notOurCharge(by) ? 0 : amount ?? null;
  // Only a carrier-arranged line carries the carrier's price, and only once
  // there is one — absent is "not priced yet" (ServiceCharge.carrierAmount).
  const carrierPriced = (by: ServiceArranger | null | undefined, amount: number | null | undefined) =>
    by === 'carrier' && amount != null ? { carrierAmount: amount } : {};
  const serviceCharges: ServiceCharge[] = [
    ...accessorials.filter((a) => isPaidService(a)
        && (t.serviceCosts[a] != null || t.serviceArrangers[a] || t.serviceProviders[a]?.providerId))
      .map((a): ServiceCharge => ({
        service: a,
        amount: priced(t.serviceArrangers[a], t.serviceCosts[a]),
        arrangedBy: t.serviceArrangers[a] ?? null,
        ...carrierPriced(t.serviceArrangers[a], t.serviceCarrierCosts[a]),
        ...providerFields(t.serviceProviders[a]),
      })),
    ...t.otherCharges.filter((c) => c.label.trim())
      .map((c): ServiceCharge => ({
        service: 'other', label: c.label.trim(), amount: priced(c.arrangedBy, c.amount), arrangedBy: c.arrangedBy,
        ...carrierPriced(c.arrangedBy, c.carrierAmount),
        ...providerFields(c.provider),
      })),
  ];
  return {
    clientPayment: t.clientPayment,
    carrierPayment: complex ? null : t.carrierPayment,
    brokerFeeTerms: complex ? null : t.brokerFeeTerms,
    specialTerms: t.specialTerms.trim(),
    complexTerms: complex ? cleanComplexTerms(t.complexTerms) : null,
    serviceCharges,
    ...(t.clientFeeMode ? { clientFeeMode: t.clientFeeMode } : {}),
    ...(t.carrierBreakdown !== null ? { carrierPayBreakdown: t.carrierBreakdown } : {}),
  };
}

/**
 * Why the form cannot be saved as it stands, or ''. Every additional service
 * must say who arranges it — the SA and the Dispatch Sheet print it beside
 * the service — and a line added by hand must have a name.
 */
export function priceTermsProblem(t: PriceTerms, accessorials: readonly Accessorial[]): string {
  if (t.otherCharges.some((c) => !c.label.trim() && (c.amount != null || c.arrangedBy))) {
    return 'Name the service for every charge added by hand in Price and Terms, or remove the line.';
  }
  const unsaid = [
    ...accessorials.filter((a) => isPaidService(a) && !t.serviceArrangers[a]).map((a) => ACCESSORIAL_LABEL[a]),
    ...t.otherCharges.filter((c) => c.label.trim() && !c.arrangedBy).map((c) => c.label.trim()),
  ];
  return unsaid.length
    ? `Choose who arranges ${unsaid.join(', ')} in Price and Terms → Additional Services — TTL, the client, the shipper, the consignee or the carrier.`
    : '';
}

/**
 * The terms with each dock-linked service's arranger put in — whoever the
 * Loading and Unloading answers say hires the crane is who arranges the
 * Crane line (see reconcileDockHelp(), which the save repeats). The forms
 * read everything through this, so the rate they show is the rate saved.
 */
export function withDockArrangers(
  t: PriceTerms, linked: Partial<Record<Accessorial, ServiceArranger | null>>,
): PriceTerms {
  const set = Object.entries(linked).filter(([, by]) => by) as [Accessorial, ServiceArranger][];
  if (!set.length) return t;
  return { ...t, serviceArrangers: { ...t.serviceArrangers, ...Object.fromEntries(set) } };
}

/** A blank box is "nothing on this leg", kept as null rather than a false 0. */
function money(v: string): number | null {
  const n = parseFloat(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The additional services as they will be saved, added up. */
export function servicesTotalOf(t: PriceTerms, accessorials: readonly Accessorial[]): number {
  return serviceChargesTotal(priceTermsForSave(t, accessorials).serviceCharges ?? []);
}

/**
 * What the carrier is paid for the services it arranges, as they will be
 * saved — the part of carrier pay that is not Freight Transportation.
 */
export function carrierServicesTotalOf(t: PriceTerms, accessorials: readonly Accessorial[]): number {
  return carrierServicesTotal({ accessorials, serviceCharges: priceTermsForSave(t, accessorials).serviceCharges });
}

/**
 * Carrier pay as saved (2026-12-11): the carrier's Freight Transportation,
 * which is the box the form types, plus what it is paid for the services it
 * arranges. Order.carrierPay stays the carrier's whole pay, so everything
 * that reads it — payments, COD, the payment split, DAT — reads the same.
 * On a load where the carrier arranges nothing, it is the typed figure.
 */
/**
 * The broker fee as saved: the form's state (the part the Total Tariff adds
 * up) plus what TTL keeps on carrier-arranged services — serviceMargin().
 */
export function brokerFeeOf(t: PriceTerms, accessorials: readonly Accessorial[], brokerFee: string): number {
  const margin = serviceMargin({ accessorials, serviceCharges: priceTermsForSave(t, accessorials).serviceCharges });
  return round2((parseFloat(brokerFee) || 0) + margin);
}

export function carrierPayOf(t: PriceTerms, accessorials: readonly Accessorial[], freight: string): number {
  return round2((parseFloat(freight) || 0) + carrierServicesTotalOf(t, accessorials));
}

/**
 * What the client pays: carrier pay + broker fee + additional services
 * (2026-11-04). The single definition, used by both order forms for what
 * they save and by this section for what it shows. Before this the Agreed
 * Rate was typed and carrier pay was worked out from it.
 */
export function agreedRateFrom(
  t: PriceTerms, accessorials: readonly Accessorial[], brokerFee: string, carrierPay: string,
): number {
  return withIncludedFees(subtotalFrom(t, accessorials, brokerFee, carrierPay), t);
}

/**
 * The price before payment-method fees: carrier pay + broker fee + services.
 *
 * `carrierPay` here is the box the form types — the carrier's Freight
 * Transportation. What the carrier is paid for a service it arranges is not
 * added: the client pays that service's own price, on its line, instead.
 */
export function subtotalFrom(
  t: PriceTerms, accessorials: readonly Accessorial[], brokerFee: string, carrierPay: string,
): number {
  return round2((parseFloat(carrierPay) || 0) + (parseFloat(brokerFee) || 0) + servicesTotalOf(t, accessorials));
}

/** The client's fees on these terms, from the price before fees. */
export function feesFrom(t: PriceTerms, subtotal: number): ClientFee[] {
  return clientFeesOn({
    subtotal,
    clientPayment: t.clientPayment,
    complexTerms: t.complexTerms.enabled ? cleanComplexTerms(t.complexTerms) : null,
  });
}

/**
 * The Total Tariff for a price before fees: the price itself when fees are
 * charged on top, the price plus every fee the client pays when they are
 * included (2026-12-07). The single place the rate takes in a fee.
 */
export function withIncludedFees(subtotal: number, t: PriceTerms): number {
  if (t.clientFeeMode !== 'included') return round2(subtotal);
  return round2(subtotal + feesTotal(feesFrom(t, subtotal)));
}

interface Props {
  brokerFee: string;
  onBrokerFee: (v: string) => void;
  carrierPay: string;
  onCarrierPay: (v: string) => void;
  /**
   * The Total Tariff on file, on the edit form. When it does not equal the
   * sum — a BATS import stored all three figures separately, and they need
   * not add up — the form says so before a save rewrites it.
   */
  storedAgreedRate?: number | null;
  laneMiles: number | null;
  terms: PriceTerms;
  onTerms: (t: PriceTerms) => void;
  /**
   * The order's freight lines, so the quote calculator opens on the load's
   * size and weight. Optional: without them it opens on the miles alone.
   */
  commodities?: readonly CommodityItem[];
  /** What is ticked in Freight — each paid service among them gets a cost line here. */
  accessorials: readonly Accessorial[];
  /**
   * Services whose arranger the Loading and Unloading answers decide —
   * dockLinkedServices(). Shown, not chosen, here.
   */
  dockLinked?: Partial<Record<Accessorial, ServiceArranger | null>>;
}

/**
 * BATS's "Price and Terms" block, shared by the new and edit order forms.
 *
 * Shown as "Total Tariff", BATS's name for it, since 2026-11-24 — it was
 * "Agreed Rate" until then. The stored field is still `agreedRate`: renaming a
 * stored field is a migration, and nobody sees it.
 * It is worked out — carrier pay, broker fee and additional services, added
 * up (agreedRateFrom()) — and carrier pay is typed.
 */
export default function PriceAndTermsSection({
  brokerFee, onBrokerFee, carrierPay, onCarrierPay, storedAgreedRate,
  laneMiles, terms, onTerms, commodities, accessorials, dockLinked = {},
}: Props) {
  const [methods, setMethods] = useState<Record<PaymentSide, PaymentMethod[]>>({
    client: [], carrier: [], brokerFee: [],
  });

  // Defaults on failure: the order still saves without any terms, and a broker
  // should not be kept from booking a load by a settings hiccup.
  useEffect(() => {
    getAppSettingsOrDefaults().then(({ settings }) => setMethods({
      client: settings.clientPaymentMethods,
      carrier: settings.carrierPaymentMethods,
      brokerFee: settings.brokerFeeTermOptions,
    }));
  }, []);

  const fee = parseFloat(brokerFee) || 0;
  // `carrierPay` is the box: the carrier's Freight Transportation. What the
  // carrier is paid in all is that plus its services — carrierPayOf().
  const freight = parseFloat(carrierPay) || 0;
  const carrierServices = carrierServicesTotalOf(terms, accessorials);
  const pay = carrierPayOf(terms, accessorials, carrierPay);
  // Whether the carrier arranges anything, priced or not: that is when the
  // box is the freight rather than the whole pay, and the sheet has a choice.
  const carrierArranges = accessorials.some((a) => isPaidService(a) && terms.serviceArrangers[a] === 'carrier')
    || terms.otherCharges.some((o) => o.label.trim() && o.arrangedBy === 'carrier');
  const services = servicesTotalOf(terms, accessorials);
  const subtotal = subtotalFrom(terms, accessorials, brokerFee, carrierPay);
  const rate = withIncludedFees(subtotal, terms);
  const mismatch = storedAgreedRate != null && storedAgreedRate > 0 && Math.abs(storedAgreedRate - rate) >= 0.005;
  // A client fee is taken of the price before fees, so it never feeds on itself.
  const clientFees = feesFrom(terms, subtotal);
  const clientFeeSum = feesTotal(clientFees);
  const feesIn = terms.clientFeeMode === 'included';
  const complex = terms.complexTerms;
  const serviceShares = brokerServiceShares(serviceChargeLines({ accessorials, serviceCharges: priceTermsForSave(terms, accessorials).serviceCharges }));
  const feeExtra = serviceShares.margin;
  /*
   * `brokerFee` (the prop, the form's state) is the fee less what TTL keeps on
   * carrier-arranged services — the part the Total Tariff adds up. The box
   * shows and takes the whole fee, which is what is saved (serviceMargin() in
   * order.ts). Keeping the state as the part means raising a service's price
   * raises the fee shown with it.
   */
  const feeTotal = round2(fee + feeExtra);
  const bases = { agreedRate: subtotal, carrierPay: pay, brokerFee: feeTotal };
  const onFeeBox = (v: string) => {
    if (v.trim() === '' && feeExtra === 0) { onBrokerFee(''); return; }
    onBrokerFee(String(round2((parseFloat(v) || 0) - feeExtra)));
  };

  const set = (patch: Partial<PriceTerms>) => onTerms({ ...terms, ...patch });
  const setComplex = (patch: Partial<ComplexTerms>) => set({ complexTerms: { ...complex, ...patch } });

  const ppm = perMile(rate, laneMiles);
  const payPpm = perMile(pay, laneMiles);

  return (
    <section className="bg-white rounded-xl border border-gray-200 p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 data-es className="text-sm font-semibold text-gray-900 uppercase tracking-wide">Price and Terms</h2>
          <p className="text-xs text-gray-500 mt-1">
            Total mileage: {laneMiles ? Math.round(laneMiles).toLocaleString() : '—'}
            {' · '}Total PPM: {ppm !== null ? usd(ppm) : '—'}
            {' · '}Carrier pay PPM: {payPpm !== null ? usd(payPpm) : '—'}
          </p>
        </div>
        {/* Starts from the form as it stands when opened — the miles, the
            freight, and whatever price is already on it — so on an existing
            order it checks the current figures rather than replacing them. */}
        <QuoteCalculatorDialog
          prefill={() => ({
            miles: laneMiles,
            milesNote: laneMiles ? 'The mileage on this order.' : undefined,
            ...quotePrefillFromItems(commodities ?? []),
            // The calculator prices the move, so it is given (and gives back)
            // the move: carrier pay and fee, without the additional services.
            customerPrice: freight + fee > 0 ? freight + fee : null,
            driverPay: freight > 0 ? freight : null,
          })}
          onApply={(r) => {
            onBrokerFee(String(r.brokerFee));
            onCarrierPay(String(round2(Math.max(0, r.agreedRate - r.brokerFee))));
          }}
        />
      </div>

      {/* field-* ids are where the SA review's "Fix" links land — see
          fixTargets.ts. A missing Total Tariff is fixed by typing what it is
          made of, so the link lands on this row and focuses Carrier Pay. */}
      <div id="field-agreedRate" className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          {/* The same box either way. It is named for what it holds: the
              carrier's whole pay, until the carrier arranges a service, when
              it becomes the freight and the pay is worked out below. */}
          <label data-es className="block text-xs font-medium text-gray-600 mb-1">
            {carrierArranges ? 'Freight Transportation (USD)' : 'Carrier Pay (USD)'}
          </label>
          <MoneyInput value={carrierPay} onChange={onCarrierPay}
            placeholder="0.00" className={INPUT} />
          {carrierArranges && (
            <p data-es className="text-xs text-gray-500 mt-1">The carrier&apos;s pay for moving the freight, before the services it arranges.</p>
          )}
        </div>
        <div>
          <label data-es className="block text-xs font-medium text-gray-600 mb-1">Broker Fee (USD)</label>
          <MoneyInput value={brokerFee === '' && feeExtra === 0 ? '' : String(feeTotal)} onChange={onFeeBox}
            placeholder="0.00" className={INPUT} />
          {feeExtra !== 0 && (
            <p className="text-xs text-gray-500 mt-1">
              {feeExtra > 0
                ? `Includes ${usd(feeExtra)} kept on services the carrier arranges.`
                : `Less ${usd(-feeExtra)} TTL covers on services the carrier arranges.`}
            </p>
          )}
        </div>
        <div>
          <label data-es className="block text-xs font-medium text-gray-600 mb-1">Total Tariff (auto)</label>
          <div className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-gray-50 text-gray-900 font-semibold">
            {rate > 0 ? usd(rate) : '—'}
          </div>
          <p className="text-xs text-gray-500 mt-1">
            {carrierArranges ? 'Freight transportation' : 'Carrier pay'} + broker fee{services - feeExtra > 0 ? ` + ${usd(round2(services - feeExtra))} additional services${feeExtra !== 0 ? ' at the carrier\'s price (what TTL keeps on them is in the broker fee)' : ''}` : ''}
            {feesIn && clientFeeSum > 0 ? ` + ${usd(clientFeeSum)} payment fees` : ''}. What the client pays
            {!feesIn && clientFeeSum > 0 ? `, plus ${usd(clientFeeSum)} in payment fees charged on top` : ''}.
          </p>
        </div>
      </div>

      {mismatch && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          The Total Tariff on file is {usd(storedAgreedRate!)}, but {carrierArranges ? 'freight transportation' : 'carrier pay'}, broker fee and additional services
          add up to {usd(rate)}. Saving will make the Total Tariff {usd(rate)}. If {usd(storedAgreedRate!)} is the
          price the client agreed, change Carrier Pay or Broker Fee until the total matches.
        </p>
      )}

      <ServiceChargesFields accessorials={accessorials} terms={terms} set={set} dockLinked={dockLinked} />

      {carrierArranges && (
        <CarrierPayBox freight={freight} services={carrierServices} total={pay}
          breakdown={terms.carrierBreakdown === true}
          onBreakdown={(carrierBreakdown) => set({ carrierBreakdown })} />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div id="field-clientPayment">
          <PaymentTermsField side="client" methods={methods.client}
            value={terms.clientPayment} onChange={(v) => set({ clientPayment: v })}
            base={feeBase('client', bases)} perPart={complex.enabled} />
        </div>
        {!complex.enabled && (
          <>
            <PaymentTermsField side="carrier" methods={methods.carrier}
              value={terms.carrierPayment} onChange={(v) => set({ carrierPayment: v })}
              base={feeBase('carrier', bases)} />
            <PaymentTermsField side="brokerFee" methods={methods.brokerFee}
              value={terms.brokerFeeTerms} onChange={(v) => set({ brokerFeeTerms: v })}
              base={feeBase('brokerFee', bases)} />
          </>
        )}
      </div>

      <div>
        <label data-es className="block text-xs font-medium text-gray-600 mb-1">Special Terms</label>
        <textarea value={terms.specialTerms} onChange={(e) => set({ specialTerms: e.target.value })} rows={2}
          maxLength={2000} placeholder="Anything the dropdowns cannot say — a deposit arrangement, a payment deadline…"
          className={`${INPUT} resize-y`} />
      </div>

      <div className="flex items-center gap-3">
        <span data-es className="text-xs font-medium text-gray-600">Enable Complex Terms</span>
        <div className="inline-flex rounded-lg border border-gray-300 overflow-hidden">
          {[false, true].map((on) => (
            <button
              key={String(on)}
              type="button"
              onClick={() => setComplex({ enabled: on })}
              className={`px-4 py-1.5 text-sm font-medium transition ${
                complex.enabled === on ? 'bg-brand-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              {on ? 'Yes' : 'No'}
            </button>
          ))}
        </div>
      </div>

      {complex.enabled && (
        <ComplexTermsFields terms={complex} onChange={setComplex} carrierPay={pay} brokerFee={feeTotal} methods={methods}
          shares={serviceShares}
          clientPayment={terms.clientPayment} fees={clientFees} subtotal={subtotal} />
      )}

      {clientFees.length > 0 && (
        <ClientFeeModeField mode={terms.clientFeeMode ?? 'additional'} fees={clientFees}
          onChange={(clientFeeMode) => set({ clientFeeMode })} />
      )}
    </section>
  );
}

function ComplexTermsFields({ terms, onChange, carrierPay, brokerFee, methods, clientPayment, fees, shares, subtotal }: {
  terms: ComplexTerms;
  /** The price before payment fees — what the client's parts should add up to. */
  subtotal: number;
  /** The service money TTL handles beyond its fee — brokerServiceShares(). */
  shares: ReturnType<typeof brokerServiceShares>;
  onChange: (patch: Partial<ComplexTerms>) => void;
  carrierPay: number;
  brokerFee: number;
  methods: Record<PaymentSide, PaymentMethod[]>;
  /** The load-wide method a client leg without its own falls back to. */
  clientPayment: OrderPaymentTerms | null;
  /** The client's fees, one per leg that carries one — clientFeesOn(). */
  fees: ClientFee[];
}) {
  // Kept while the amount is emptied and typed again in one sitting; the
  // save drops terms on a leg with no money (cleanComplexTerms()).
  const setLeg = (leg: ComplexLeg, patch: Partial<LegTerms>) =>
    onChange({ legTerms: { ...terms.legTerms, [leg]: { ...terms.legTerms?.[leg], ...patch } } });

  /*
   * "Fill in the rest" on an empty box, so nobody works the last payment out
   * by hand (2026-12-11). Only where the answer is unambiguous: a payment
   * from the client to us makes up whatever the client still owes, and
   * Broker Pays Carrier whatever the carrier is still owed. Customer Pays
   * Carrier and Carrier Pays Broker move both sides at once, so they get none.
   */
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const restFor = (leg: ComplexLeg): number => {
    if ((terms[leg] ?? 0) > 0) return 0;
    if (leg === 'customerPaysBroker' || leg === 'customerPaysBroker2') return r2(subtotal - clientPaysInParts(terms));
    if (leg === 'brokerPaysCarrier') {
      return r2(carrierPay - (terms.customerPaysCarrier ?? 0) + (terms.carrierPaysBroker ?? 0));
    }
    return 0;
  };

  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50/60 p-4 space-y-4">
      <div>
        <p data-es className="text-sm font-semibold text-gray-800">Complex Payment Terms</p>
        <p className="text-xs text-gray-500 mt-0.5">
          <Bi>Who pays whom on this load. These replace the carrier pay terms and broker fee terms.
          Each box below reads Balanced once the payments add up.</Bi>
        </p>
      </div>
      <ComplexBalance terms={terms} subtotal={subtotal} carrierPay={carrierPay} brokerFee={brokerFee}
        clientPayment={clientPayment} {...shares} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {COMPLEX_LEGS.map((leg) => (
          <div key={leg}>
            <label className="block text-xs font-medium text-gray-600 mb-1">{COMPLEX_LEG_LABEL[leg]}</label>
            <MoneyInput
              value={terms[leg] == null ? '' : String(terms[leg])}
              onChange={(v) => onChange({ [leg]: money(v) })}
              placeholder="0.00"
              className={INPUT}
            />
            {restFor(leg) > 0 && (
              <button type="button" onClick={() => onChange({ [leg]: restFor(leg) })}
                className="mt-1 text-xs font-medium text-brand-600 hover:text-brand-700">
                Fill in the rest: {usd(restFor(leg))}
              </button>
            )}
            {(terms[leg] ?? 0) > 0 && (
              <LegTermsFields value={terms.legTerms?.[leg] ?? {}} methods={methods[LEG_METHOD_SIDE[leg]]}
                onChange={(patch) => setLeg(leg, patch)} amount={terms[leg] ?? 0}
                fallback={LEG_METHOD_SIDE[leg] === 'client' ? clientPayment : null}
                clientFee={fees.find((f) => f.leg === leg) ?? null} />
            )}
          </div>
        ))}
      </div>
      <p className="text-xs text-gray-500">
        <Bi>How and when each payment is made prints on the client&apos;s SA under the payments the client makes.
        Leave them blank to say nothing. A method&apos;s fee is taken of that payment; a payment from the client with
        no method of its own uses Client Payment Method above.</Bi>
      </p>
    </div>
  );
}

/**
 * One leg's method and timing, under its amount. Both optional. The method
 * is a copy of the option's name — see LegTerms for why it carries no fee.
 */
function LegTermsFields({ value, methods, onChange, amount, fallback, clientFee }: {
  value: LegTerms;
  methods: PaymentMethod[];
  onChange: (patch: Partial<LegTerms>) => void;
  /** This leg's amount — what its fee is taken of. */
  amount: number;
  /** Client Payment Method, for a client leg; null otherwise. */
  fallback: OrderPaymentTerms | null;
  /** The fee the client pays on this leg, or null. */
  clientFee: ClientFee | null;
}) {
  const SMALL = 'w-full border border-gray-300 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-brand-400';
  // An option renamed or removed in Settings since it was picked stays
  // listed under the name it was saved with, rather than reading as blank.
  const stale = value.methodName && !methods.some((m) => m.id === value.methodId);
  const own = legFeeTerms(value);
  return (
    <div className="mt-1.5 grid grid-cols-2 gap-1.5">
      <select value={value.methodName ? (stale ? '__kept' : value.methodId ?? '') : ''} aria-label="Payment method"
        onChange={(e) => {
          const m = methods.find((x) => x.id === e.target.value);
          if (e.target.value === '__kept') return;
          // The fee is copied with the method, like every other terms pick:
          // a fee changed in Settings later does not reprice this load.
          onChange(m
            ? { methodId: m.id, methodName: m.name, feeType: m.feeType, feeAmount: m.feeAmount, feePayer: m.feePayer }
            : { methodId: undefined, methodName: undefined, feeType: undefined, feeAmount: undefined, feePayer: undefined });
        }}
        className={`${SMALL} ${value.methodName ? '' : 'text-gray-400'}`}>
        <option data-es value="">Method…</option>
        {stale && <option value="__kept">{value.methodName}</option>}
        {methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      <select value={value.when ?? ''} aria-label="When it is paid"
        onChange={(e) => onChange({ when: (e.target.value || undefined) as PaymentWhen | undefined })}
        className={`${SMALL} ${value.when ? '' : 'text-gray-400'}`}>
        <option data-es value="">When…</option>
        {PAYMENT_WHENS.map((w) => <option key={w} value={w}>{PAYMENT_WHEN_LABEL[w]}</option>)}
      </select>
      {value.when === 'days_after_delivery' && (
        <label className="col-span-2 flex items-center gap-2 text-xs text-gray-600">
          <span data-es>Within</span>
          <input type="number" min={1} max={365} step={1} value={value.days ?? ''} aria-label="Days after delivery"
            onChange={(e) => onChange({ days: e.target.value ? Number(e.target.value) : undefined })}
            className={`${SMALL} w-20`} />
          <span data-es>days of delivery</span>
        </label>
      )}
      {value.when === 'on_date' && (
        <div className="col-span-2">
          <DateField value={value.date ?? ''} ariaLabel="Due by"
            onChange={(v) => onChange({ date: v || undefined })} className={SMALL} />
        </div>
      )}
      {own && own.feeType !== 'none' ? (
        // The leg's own method has a fee: say what it comes to and let the
        // payer be changed for this load, as the load-wide dropdowns do.
        <div className="col-span-2 flex items-center gap-2 text-xs text-gray-600">
          <span className="whitespace-nowrap">
            Fee {usd(paymentFee(own, amount))}{own.feeType === 'percent' ? ` (${feeRateLabel(own)})` : ''}, paid by
          </span>
          <select value={own.feePayer} aria-label="Fee paid by"
            onChange={(e) => onChange({ feePayer: e.target.value as FeePayer })} className={SMALL}>
            {FEE_PAYERS.map((p) => <option key={p} value={p}>{FEE_PAYER_LABEL[p]}</option>)}
          </select>
        </div>
      ) : !own && clientFee && fallback ? (
        <p className="col-span-2 text-xs text-gray-600">
          Fee {usd(clientFee.amount)}{clientFee.percent ? ` (${clientFee.rateLabel})` : ''}, from Client Payment Method
        </p>
      ) : null}
    </div>
  );
}

/**
 * Where the client's payment-method fees go — clientFees.ts. Drawn only when
 * there is a fee the client pays, because otherwise the choice changes nothing.
 */
function ClientFeeModeField({ mode, fees, onChange }: {
  mode: ClientFeeMode;
  fees: ClientFee[];
  onChange: (m: ClientFeeMode) => void;
}) {
  return (
    <div id="field-clientFeeMode" className="rounded-lg border border-gray-200 bg-gray-50/60 p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <span data-es className="text-xs font-medium text-gray-600">Payment fees</span>
        <div className="inline-flex rounded-lg border border-gray-300 overflow-hidden">
          {CLIENT_FEE_MODES.map((m) => (
            <button key={m} type="button" onClick={() => onChange(m)}
              className={`px-3 py-1.5 text-sm font-medium transition ${
                mode === m ? 'bg-brand-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'
              }`}>
              {CLIENT_FEE_MODE_LABEL[m]}
            </button>
          ))}
        </div>
      </div>
      <ul className="text-xs text-gray-700 space-y-0.5">
        {fees.map((f, i) => (
          <li key={i} className="flex justify-between gap-3">
            <span>{feeLabel(f, (leg) => COMPLEX_LEG_LABEL[leg])}</span>
            <span className="font-medium tabular-nums">{usd(f.amount)}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-gray-500">
        {mode === 'included'
          ? <Bi>Added into the Total Tariff. The SA and invoice do not mention a fee.</Bi>
          : <Bi>Kept out of the Total Tariff. The SA and invoice list each fee and the payment method that causes it, and the total with fees.</Bi>}
      </p>
    </div>
  );
}

/**
 * Additional Services: a line per paid service ticked in Freight, plus any
 * typed by hand. Their total is one of the three parts the Total Tariff is
 * added up from — see agreedRateFrom().
 */
function ServiceChargesFields({ accessorials, terms, set, dockLinked }: {
  accessorials: readonly Accessorial[];
  terms: PriceTerms;
  set: (patch: Partial<PriceTerms>) => void;
  dockLinked: Partial<Record<Accessorial, ServiceArranger | null>>;
}) {
  const { serviceCosts: costs, serviceArrangers: arrangers, serviceProviders: providers,
    serviceCarrierCosts: carrierCosts, otherCharges: others } = terms;
  const onProviders = (serviceProviders: PriceTerms['serviceProviders']) => set({ serviceProviders });
  const onOthers = (otherCharges: OtherCharge[]) => set({ otherCharges });
  /*
   * The carrier's price starts as a copy of the client's and follows it while
   * the two are the same (a straight pass-through, the usual case), so it
   * takes no typing; once it is typed differently it is left alone.
   */
  const follows = (carrier: number | null | undefined, client: number | null | undefined) =>
    carrier == null || carrier === client;
  const setCost = (a: Accessorial, v: number | null) => set({
    serviceCosts: { ...costs, [a]: v },
    ...(arrangers[a] === 'carrier' && follows(carrierCosts[a], costs[a])
      ? { serviceCarrierCosts: { ...carrierCosts, [a]: v } } : {}),
  });
  const setArranger = (a: Accessorial, v: ServiceArranger | null) => set({
    serviceArrangers: { ...arrangers, [a]: v },
    ...(v === 'carrier' && carrierCosts[a] == null && costs[a] != null
      ? { serviceCarrierCosts: { ...carrierCosts, [a]: costs[a] } } : {}),
  });
  const paid = accessorials.filter(isPaidService);
  const lines = [
    ...paid.map((a) => ({ amount: notOurCharge(arrangers[a]) ? 0 : costs[a] ?? null })),
    ...others.filter((o) => o.label.trim()).map((o) => ({ amount: notOurCharge(o.arrangedBy) ? 0 : o.amount })),
  ];
  const total = serviceChargesTotal(lines);
  const setOther = (i: number, patch: Partial<OtherCharge>) =>
    onOthers(others.map((o, j) => {
      if (j !== i) return o;
      const next = { ...o, ...patch };
      // The same following rule as a ticked service's line.
      if ('amount' in patch && next.arrangedBy === 'carrier' && follows(o.carrierAmount, o.amount)) next.carrierAmount = patch.amount;
      if (patch.arrangedBy === 'carrier' && o.carrierAmount == null && o.amount != null) next.carrierAmount = o.amount;
      return next;
    }));
  const full = paid.length + others.length >= MAX_SERVICE_CHARGES;

  return (
    <div id="field-serviceCharges" className="rounded-lg border border-gray-200 bg-gray-50/60 p-4 space-y-3">
      {/*
        The intro used to be one seven-sentence paragraph above the lines
        (2026-12-11). One line says what the block is; the rules are folded
        under "How these work" for whoever needs them.
      */}
      <div>
        <p data-es className="text-sm font-semibold text-gray-800">Additional Services</p>
        <p className="text-xs text-gray-500 mt-0.5">
          <Bi>What the client pays for each service on top of the freight, and who arranges it.</Bi>
        </p>
        <details className="mt-1 text-xs text-gray-600">
          <summary data-es className="cursor-pointer select-none text-brand-600 hover:text-brand-700 w-fit">How these work</summary>
          <ul className="mt-1.5 ml-4 list-disc space-y-1">
            <li><Bi>Tick a service under Freight → Additional Services and its line appears here. Add anything rarer by hand.</Bi></li>
            <li><Bi>The total is added to carrier pay and the broker fee to make the Total Tariff.</Bi></li>
            <li><Bi>If the client, the shipper or the consignee arranges it, it costs $0 and the SA says who arranges it instead of a price.</Bi></li>
            <li><Bi>If the carrier arranges it, say what the carrier gets. That is paid inside Carrier Pay, and is the only price the Dispatch Sheet shows.</Bi></li>
            <li><Bi>A service used for loading or unloading is arranged by whoever Loading and Unloading says hires it.</Bi></li>
          </ul>
        </details>
      </div>

      {paid.length === 0 && others.length === 0 ? (
        <p data-es className="text-xs text-gray-500 italic">No additional services on this load.</p>
      ) : (
        // Column headings, on wide screens only — a phone stacks the boxes.
        <div className={`${ROW} hidden sm:grid px-3 -mb-1 text-[11px] font-medium uppercase tracking-wide text-gray-500`}>
          <span data-es>Service</span>
          <span data-es>Arranged by</span>
          <span data-es>Client pays</span>
          <span />
        </div>
      )}

      {paid.map((a) => (
        <div key={a} className={`${ROW} ${CARD}`}>
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-800">{ACCESSORIAL_LABEL[a]}<AccessorialHelp a={a} /></span>
          {a in dockLinked && dockLinked[a] ? (
            // Decided by who hires the help at the dock — one fact, one place.
            <div className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-gray-50 text-gray-700"
              title="Set in Loading and Unloading: whoever hires this help arranges the service">
              {SERVICE_ARRANGER_LABEL[dockLinked[a]!]}
              <span data-es className="block text-[11px] text-gray-500">From Loading and Unloading</span>
            </div>
          ) : (
            <ArrangerSelect value={arrangers[a] ?? null} onChange={(v) => setArranger(a, v)} />
          )}
          <CostInput arrangedBy={arrangers[a] ?? null}
            value={costs[a] ?? null} onChange={(v) => setCost(a, v)} />
          {/* No remove here: the line belongs to the tick box in Freight. */}
          <span />
          <ProviderRow arrangedBy={arrangers[a] ?? null} service={a}
            value={providers[a] ?? {}} onChange={(v) => onProviders({ ...providers, [a]: v })} />
          {arrangers[a] === 'carrier' && (
            <CarrierCostRow value={carrierCosts[a] ?? null} clientPrice={costs[a] ?? null}
              onChange={(v) => set({ serviceCarrierCosts: { ...carrierCosts, [a]: v } })} />
          )}
        </div>
      ))}

      {others.map((o, i) => (
        <div key={i} className={`${ROW} ${CARD}`}>
          <input
            value={o.label}
            onChange={(e) => setOther(i, { label: e.target.value })}
            list="other-charge-suggestions"
            maxLength={80}
            placeholder="Service, e.g. Detention"
            aria-label="Service name"
            className={INPUT}
          />
          <ArrangerSelect value={o.arrangedBy} onChange={(v) => setOther(i, { arrangedBy: v })} />
          <CostInput arrangedBy={o.arrangedBy} value={o.amount} onChange={(v) => setOther(i, { amount: v })} />
          <button type="button" onClick={() => onOthers(others.filter((_, j) => j !== i))}
            aria-label="Remove this charge"
            className="p-1.5 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50 transition">
            <X className="w-4 h-4" />
          </button>
          <ProviderRow arrangedBy={o.arrangedBy} service="other"
            value={o.provider ?? {}} onChange={(v) => setOther(i, { provider: v })} />
          {o.arrangedBy === 'carrier' && (
            <CarrierCostRow value={o.carrierAmount ?? null} clientPrice={o.amount} onChange={(v) => onOthers(others.map((x, j) => (j === i ? { ...x, carrierAmount: v } : x)))} />
          )}
        </div>
      ))}
      <datalist id="other-charge-suggestions">
        {OTHER_CHARGE_SUGGESTIONS.map((s) => <option key={s} value={s} />)}
      </datalist>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <button type="button" disabled={full}
          onClick={() => onOthers([...others, { label: '', amount: null, arrangedBy: null }])}
          className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700 disabled:opacity-50">
          <Plus className="w-4 h-4" /> Add a charge by hand
        </button>
        {lines.length > 0 && (
          <p className="text-xs text-gray-600">
            Additional services: <span className="font-semibold text-gray-900">{usd(total)}</span>
          </p>
        )}
      </div>
    </div>
  );
}

/** Service name · who arranges it · cost · remove, on wide screens; stacked on a phone. */
const ROW = 'grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_9rem_9rem_2rem] gap-x-2 gap-y-2 items-center';

/** Each service line is its own box, so a line's provider and carrier price read as belonging to it. */
const CARD = 'rounded-lg border border-gray-200 bg-white p-3';

/** The small label over a second-row box (the provider, the carrier's price). */
const SUBLABEL = 'block text-[11px] font-medium text-gray-500 mb-1';

/**
 * Who does the work, under a service line, from the 3rd-party directory —
 * so the SA review can show the reviewer who we are sending and how to reach
 * them. Optional, and not offered when the client, the shipper or the
 * consignee arranges it: they hire and pay their own, and we would only be
 * guessing. A provider picked earlier stays on the line if that changes,
 * and is shown, so it is never dropped without anybody seeing it.
 */
function ProviderRow({ arrangedBy, service, value, onChange }: {
  arrangedBy: ServiceArranger | null;
  service: Accessorial | 'other';
  value: ProviderChoice;
  onChange: (v: ProviderChoice) => void;
}) {
  if (notOurCharge(arrangedBy) && !value.providerId) return null;
  // Leaves the price column free when the carrier's price sits under it.
  const end = arrangedBy === 'carrier' ? 'sm:col-end-3' : 'sm:col-end-4';
  return (
    <div className={`col-span-2 sm:col-start-1 ${end} self-start`}>
      <span data-es className={SUBLABEL}>Who does the work</span>
      <ProviderPicker service={providerServiceForAccessorial(service)} value={value} onChange={onChange} />
    </div>
  );
}

/** Who arranges it. Required before the form saves — see priceTermsProblem(). */
function ArrangerSelect({ value, onChange }: {
  value: ServiceArranger | null;
  onChange: (v: ServiceArranger | null) => void;
}) {
  return (
    <select value={value ?? ''} aria-label="Arranged by"
      onChange={(e) => onChange(isServiceArranger(e.target.value) ? e.target.value : null)}
      className={`${INPUT} ${value ? '' : 'text-gray-400'}`}>
      <option data-es value="">Arranged by…</option>
      {SERVICE_ARRANGERS.map((a) => <option key={a} value={a}>{SERVICE_ARRANGER_LABEL[a]}</option>)}
    </select>
  );
}

/**
 * The cost, unless the client arranges it: then it is $0 by definition, and
 * the SA and invoice print "Arranged by the client" where the price would be.
 */
function CostInput({ arrangedBy, value, onChange }: {
  arrangedBy: ServiceArranger | null;
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  if (arrangedBy && notOurCharge(arrangedBy)) {
    const who = SERVICE_ARRANGER_LABEL[arrangedBy].toLowerCase();
    return (
      <div className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-gray-50 text-gray-500"
        title={`The ${who} arranges it, so it costs the client nothing through us`}>
        $0.00 · {who}
      </div>
    );
  }
  return (
    <MoneyInput value={value == null ? '' : String(value)} onChange={(v) => onChange(money(v))}
      placeholder="0.00" className={INPUT} />
  );
}

/**
 * What the carrier is paid for a service it arranges (2026-12-11), under the
 * line. Part of carrier pay, not of the Total Tariff — the client pays the
 * line's own price. Blank is "not priced yet", which the Dispatch Sheet's
 * review points out; 0 is "the carrier covers it out of the freight".
 */
function CarrierCostRow({ value, clientPrice, onChange }: {
  value: number | null;
  clientPrice: number | null;
  onChange: (v: number | null) => void;
}) {
  /*
   * Sits directly under the client's price, so the two figures read as a
   * pair. It used to be a full-width violet band with a sentence beside the
   * box; the sentence is now the tooltip, and a short note says when the two
   * are still the same.
   */
  const same = value != null && value === clientPrice;
  return (
    <div className="col-span-2 sm:col-start-3 sm:col-end-4 self-start"
      title="Paid to the carrier inside Carrier Pay. Follows the client's price until you type a different one.">
      <span data-es className={`${SUBLABEL} text-violet-700`}>Carrier gets</span>
      <MoneyInput value={value == null ? '' : String(value)} onChange={(v) => onChange(money(v))}
        placeholder="0.00" aria-label="Carrier gets"
        className="w-full border border-violet-300 bg-violet-50/60 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400" />
      {same && <span data-es className="block mt-1 text-[11px] text-gray-500">Same as client</span>}
    </div>
  );
}

/**
 * Carrier pay worked out, and whether the Dispatch Sheet shows how — drawn
 * only when the carrier arranges a service (2026-12-11). Unticked, the sheet
 * prints the one total with a line saying it covers those services.
 */
function CarrierPayBox({ freight, services, total, breakdown, onBreakdown }: {
  freight: number; services: number; total: number; breakdown: boolean; onBreakdown: (on: boolean) => void;
}) {
  return (
    <div id="field-carrierPay" className="rounded-lg border border-violet-200 bg-violet-50/40 p-4 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <p data-es className="text-sm font-semibold text-gray-800">Carrier Pay (auto)</p>
        <p className="text-lg font-semibold tabular-nums text-gray-900">{usd(total)}</p>
      </div>
      <p className="text-xs text-gray-600">
        Freight transportation {usd(freight)} + services the carrier arranges {usd(services)}. What the carrier is paid in all.
      </p>
      <label className="flex items-start gap-2 text-sm text-gray-700">
        <input type="checkbox" checked={breakdown} onChange={(e) => onBreakdown(e.target.checked)}
          className="mt-0.5 rounded border-gray-300 text-brand-600 focus:ring-brand-400" />
        <span>
          <span data-es className="font-medium">Show the breakdown on the Dispatch Sheet</span>
          <span className="block text-xs text-gray-500">
            <Bi>Ticked, the carrier sees Freight Transportation and each service with its price. Unticked, they see one
            Carrier Pay total, with a note that it includes the services they arrange.</Bi>
          </span>
        </span>
      </label>
    </div>
  );
}

