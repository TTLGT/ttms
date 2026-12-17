import { formatLongDateRange } from '@/lib/dateFormat';
import { phoneRegionOf, PHONE_COUNTRY_CODE } from '@/lib/phone';
import { DEFAULT_TERMS } from '@/types/agreementTerms';
import { withCountry } from '@/types/addressCountry';
import type { ConfirmationFreight, ConfirmationPayment, ConfirmationStop } from '@/types/loadConfirmation';

/**
 * What the signing page shows, worked out from a signing link's stored data.
 * One mapping for the public page (`/sign/[token]`) and the staff preview on
 * the order (`/dashboard/orders/{id}/agreement`), so the preview cannot drift
 * from what the client actually sees.
 *
 * Plain values only — it crosses from the server into a client component, and
 * Firestore timestamps do not.
 */

export interface SignFormData {
  type: 'carrier_agreement' | 'shipper_agreement';
  orderNumber: string;
  partyName: string;
  driverName: string;
  commodity: string;
  weight: string;
  pieces: string;
  dimensions: string;
  originStr: string;
  destinationStr: string;
  pickupDate: string;
  deliveryDate: string;
  rate: string;
  /**
   * The client's rate line by line — Freight Transportation, then each priced
   * additional service — adding up to `rate`. Client links sent from
   * 2026-11-04 with a priced service only; absent otherwise, and the rate is
   * shown as one figure as it always was.
   *
   * On a carrier link (2026-12-11), the carrier's pay the same way — Freight
   * Transportation and each service the carrier arranges — only when the load
   * chose to break it down (carrierChargeLines()).
   */
  charges?: { label: string; amount: string }[];
  /**
   * Under a carrier's one total, when it covers services the carrier
   * arranges — carrierAllInclusiveNote(). Carrier links from 2026-12-11 only.
   */
  payNote?: string;
  /**
   * The order's notes as a link sent before 2026-10-14 was shown them, when
   * the one Notes box went on everything. '' on every link since: notes are
   * internal now, and what the signer sees is `instructions`.
   */
  notes: string;
  /** Our special instructions for whoever signs — the client's or the carrier's. */
  instructions: string;
  /**
   * What the client typed into "Special instructions" when they signed this
   * link. '' until signed, and on carrier links. Theirs, kept beside ours.
   */
  signerInstructions: string;
  /**
   * Who loads, unloads and counts — only the questions answered on the
   * order when it was sent. A carrier link carries dockWorkLines() (since
   * 2026-10-15); a client link carries clientDockLines(), loading and
   * unloading only (since 2026-11-06).
   */
  dockWork?: { label: string; value: string }[];
  /**
   * What the load needs beyond a truck and a driver, as labels — both
   * documents. Absent on links sent before 2026-10-15, and empty when the
   * order asked for none.
   */
  accessorials?: string[];
  /**
   * Paid services arranged for the load (a crane, a tow), as labels — names
   * only. Split out of `accessorials` on links sent from 2026-11-04; an
   * older link has none here and carries them in `accessorials`.
   */
  services?: string[];
  terms?: string;
  stops?: ConfirmationStop[];
  freight?: ConfirmationFreight[];
  equipment?: string;
  payment?: ConfirmationPayment | null;
  /** The rate plus fees charged on top, written out; '' when there are none. */
  totalWithFees?: string;
  validUntil?: string;
  sentByName?: string;
  sentByEmail?: string;
  /**
   * The load's broker — who the signer should call. '' on links sent before
   * brokers were named, which show the sender instead. See paperworkBroker().
   */
  brokerName?: string;
  brokerEmail?: string;
  /** Work number with its extension, ready to print. */
  brokerPhone?: string;
  version?: number;
  revisedNote?: string;
  /*
   * The client's own details and two dates, for the PDF's header — what BATS
   * printed there. Client copies only, and '' on links sent before they were
   * copied onto the link: the PDF leaves out what it does not have rather
   * than reading today's order.
   */
  clientContactName?: string;
  /** Street, then "City, ST ZIP". */
  clientAddressLines?: string[];
  clientPhone?: string;
  orderDate?: string;
  firstAvailablePickup?: string;
}

/** A stored phone as it prints on paper: the country code in front of anything not American. */
function paperPhone(raw: unknown, region: unknown): string {
  const phone = typeof raw === 'string' ? raw.trim() : '';
  if (!phone) return '';
  const r = phoneRegionOf(region);
  return r === 'US' ? phone : `+${PHONE_COUNTRY_CODE[r]} ${phone}`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function addressLines(a: any): string[] {
  if (!a || typeof a !== 'object') return [];
  const place = withCountry([[a.city, a.state].filter(Boolean).join(', '), a.zip].filter(Boolean).join(' '), a);
  return [String(a.street ?? '').trim(), place.trim()].filter(Boolean);
}

export function longDate(ts: { toDate?: () => Date } | null | undefined): string {
  if (!ts?.toDate) return '—';
  return ts.toDate().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

function currency(n: number): string {
  if (!n) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function signFormData(data: Record<string, any>): SignFormData {
  // `shipper_agreement` is the client's load confirmation — the token type is
  // historical and names the field it writes, not who signs it.
  const isClient = data.type === 'shipper_agreement';
  return {
    type: isClient ? 'shipper_agreement' : 'carrier_agreement',
    orderNumber: String(data.orderNumber ?? ''),
    /*
     * Who the document names.
     *
     * `shipperName` is the fallback: links emailed before the load confirmation
     * was readdressed to the client stored the name under that key, and they
     * stay live for seven days. Without it, a carrier or client part-way through
     * signing would see a blank party name on a legal document.
     */
    partyName: isClient ? (data.clientName || data.shipperName || '') : (data.carrierName || ''),
    driverName: data.driverName || '',
    commodity: data.commodity || '',
    weight: data.weight ? `${Number(data.weight).toLocaleString()} lbs` : '—',
    pieces: data.pieces ? String(data.pieces) : '—',
    dimensions: data.dimensions || '',
    originStr: data.originStr || '—',
    destinationStr: data.destinationStr || '—',
    pickupDate: formatLongDateRange(data.pickupDate, data.pickupDateEnd),
    deliveryDate: formatLongDateRange(data.deliveryDate, data.deliveryDateEnd),
    rate: currency(isClient ? data.agreedRate : data.carrierPay),
    // Each link carries only its own party's lines, so no filter on the type.
    charges: Array.isArray(data.charges)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ? data.charges.filter((l: any) => l && typeof l.label === 'string' && typeof l.amount === 'number')
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        // A service the client arranges carries words, not a price.
        .map((l: any) => ({ label: l.label, amount: typeof l.note === 'string' && l.note ? l.note : currency(l.amount) }))
      : undefined,
    payNote: !isClient && typeof data.payNote === 'string' && data.payNote ? data.payNote : undefined,
    notes: data.notes || '',
    instructions: typeof data.specialInstructions === 'string' ? data.specialInstructions : '',
    signerInstructions: typeof data.signerInstructions === 'string' ? data.signerInstructions : '',
    // Both kinds of link since 2026-11-06: the client's carries who loads and
    // unloads, the carrier's the counts as well.
    dockWork: Array.isArray(data.dockWork)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ? data.dockWork.filter((l: any) => l && typeof l.label === 'string' && typeof l.value === 'string')
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((l: any) => ({ label: l.label, value: l.value }))
      : undefined,
    accessorials: Array.isArray(data.accessorials)
      ? data.accessorials.filter((a: unknown): a is string => typeof a === 'string' && a.length > 0)
      : undefined,
    services: Array.isArray(data.services)
      ? data.services.filter((a: unknown): a is string => typeof a === 'string' && a.length > 0)
      : undefined,
    // A link sent before its party's terms were a setting has no copy of
    // them, and was sent under the standard wording — which is what it shows.
    terms: typeof data.termsText === 'string' && data.termsText
      ? data.termsText
      : DEFAULT_TERMS[isClient ? 'client' : 'carrier'],
    // Both kinds of link: the client's since the full review, the carrier's
    // since 2026-12-17. A link without them shows the one-line lane.
    stops: Array.isArray(data.stops) ? data.stops : undefined,
    freight: isClient && Array.isArray(data.freight) ? data.freight : undefined,
    // Both documents. A carrier link sent before 2026-10-21 carries none and
    // shows none, rather than reading today's order.
    equipment: typeof data.equipment === 'string' ? data.equipment : '',
    // Each side's own: the client's on an SA, carrierPaymentDetails() on a
    // Dispatch Sheet. Carrier links sent before 2026-12-07 carry none.
    payment: data.payment ?? null,
    totalWithFees: isClient && typeof data.totalWithFees === 'number' ? currency(data.totalWithFees) : '',
    validUntil: longDate(data.expiresAt),
    sentByName: data.sentByName || '',
    sentByEmail: data.sentByEmail || '',
    brokerName: data.brokerName || '',
    brokerEmail: data.brokerEmail || '',
    brokerPhone: data.brokerPhone || '',
    version: typeof data.version === 'number' ? data.version : undefined,
    revisedNote: typeof data.version === 'number' && data.version > 1
      ? `This is an updated agreement${data.changedSections ? ` (changed: ${data.changedSections})` : ''}. It replaces the version we sent you${data.previousSentAt ? ` on ${longDate(data.previousSentAt)}` : ' before'}. Please review it again before signing.`
      : undefined,
    clientContactName: isClient ? String(data.clientContactName ?? '') : undefined,
    clientAddressLines: isClient ? addressLines(data.clientAddress) : undefined,
    clientPhone: isClient ? paperPhone(data.clientPhone, data.clientPhoneRegion) : undefined,
    orderDate: isClient ? formatLongDateRange(data.orderCreatedAt, null, '') : undefined,
    firstAvailablePickup: isClient ? formatLongDateRange(data.firstAvailablePickup, null, '') : undefined,
  };
}
