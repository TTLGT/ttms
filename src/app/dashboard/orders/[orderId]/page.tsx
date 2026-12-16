'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import {
  AlertTriangle, Check, CheckCircle2, ChevronsDownUp, ChevronsUpDown, ClipboardList, ExternalLink, FilePen, FileSignature, FileText, IdCard, ListChecks,
  Lock, Mail, Map, MapPin, Package, Phone, Plus, RefreshCw, Route, ShieldCheck, Smartphone, StickyNote, Truck, Undo2, User, UserRound, Users, X,
} from 'lucide-react';
import Link from 'next/link';
import {
  announceOrderEvent, getOrder, orderDocumentUrl, requestOrderAccess, updateOrderStatus, updateOrder,
  listOrdersPage, createOrder, listOrderHistory,
} from '@/lib/orders';
import NoAccessPanel from '@/components/access/NoAccessPanel';
import CopyLinkButton from '@/components/CopyLinkButton';
import DiscussButton from '@/components/chat/DiscussButton';
import { listCarriers } from '@/lib/carriers';
import PriceAndTermsCard from '@/components/orders/PriceAndTermsCard';
import SectionEditLink from '@/components/orders/SectionEditLink';
import BolSendPanel from '@/components/orders/BolSendPanel';
import BolVersions from '@/components/orders/BolVersions';
import BolOutdatedBanner from '@/components/orders/BolOutdatedBanner';
import { bolFingerprint, bolOutdated } from '@/types/bolRequest';
import BolMissingNotice from '@/components/orders/BolMissingNotice';
import { READINESS_FIX } from '@/components/orders/fixTargets';
import BolDetailsFields from '@/components/orders/BolDetailsFields';
import AgreementPdfPreview from '@/components/orders/AgreementPdfPreview';
import type { CommodityItem, Order, OrderStatus } from '@/types/order';
import type { Carrier } from '@/types/carrier';
import {
  STATUS_LABEL,
  STATUS_NEXT,
  clientSignatureSatisfied,
  clientAddedInstructionsOf,
  displayStatus,
  formatDimensions,
  hasVehicleDetails,
  vehicleSummary,
  itemWeightLb,
  orderCommodityItems,
  totalCommodityValue, LOAD_TYPE_LABEL,
  buildTripMapUrl,
  tripAddresses,
  orderPickups,
  orderDeliveries,
  formatLaneMiles,
  isRoutableAddress,
  laneMilesAtNote,
  laneMilesCaption,
  laneMilesLabel,
  orderDisplayNumber,
  orderAltNumber,
  accessorialLabels,
} from '@/types/order';
import { fetchTripDistance } from '@/lib/routeDistanceClient';
import { toDate } from '@/lib/dateFormat';
import type { Timestamp } from 'firebase/firestore';
import StatusBadge from '@/components/orders/StatusBadge';
import TimeZoneBadge from '@/components/orders/TimeZoneBadge';
import RouteStops, { RouteViewSwitch } from '@/components/orders/RouteStops';
import DriverLicenseUpload from '@/components/orders/DriverLicenseUpload';
import QuickAddCarrierModal from '@/components/carriers/QuickAddCarrierModal';
import CarrierCompliance from '@/components/carriers/CarrierCompliance';
import DriverPicker from '@/components/carriers/DriverPicker';
import PhoneValue from '@/components/PhoneValue';
import { phoneRegionOf } from '@/lib/phone';
import type { PhoneRegion } from '@/lib/phone';
import type { DriverChoice } from '@/components/carriers/DriverPicker';
import PartyLink from '@/components/parties/PartyLink';
import PartyContact from '@/components/parties/PartyContact';
import OrderClientInfo from '@/components/orders/OrderClientInfo';
import { getParty } from '@/lib/parties';
import type { Party } from '@/types/party';
import PersonNameFields from '@/components/PersonNameFields';
import DocumentUpload, { DownloadLink } from '@/components/orders/DocumentUpload';
import OrderFiles from '@/components/orders/OrderFiles';
import OrderReadinessCard from '@/components/orders/OrderReadinessCard';
import OrderTermsCard from '@/components/orders/OrderTermsCard';
import ChangeOrderPanel from '@/components/orders/ChangeOrderPanel';
import { RequestSaButton, SaRequestPanel } from '@/components/orders/SaRequestPanel';
import type { FixTarget, SeeTarget } from '@/components/orders/fixTargets';
import SaVerificationRecord from '@/components/orders/SaVerificationRecord';
import CarrierVettingRecords, { CarrierVettingDocumentsRow } from '@/components/orders/CarrierVettingRecords';
import SaAgreementVersions from '@/components/orders/SaAgreementVersions';
import { fetchOrderReadiness, fetchSignedSaProof, listAgreementVersions } from '@/lib/orderPaperwork';
import SignedSaUploads from '@/components/orders/SignedSaUploads';
import OrderFileSlot from '@/components/orders/OrderFileSlot';
import RecordImportBadge, { RecordImportRemoved } from '@/components/orders/RecordImportBadge';
import ClientSignLink from '@/components/orders/ClientSignLink';
import { carrierTextTargets, partyTextTargets } from '@/lib/signText';
import DriverLinkCard, { type DriverLinkState } from '@/components/orders/DriverLinkCard';
import DatPostCard from '@/components/orders/DatPostCard';
import DatTag from '@/components/orders/DatTag';
import { PartHeading, Pill, Tile, type HealthCheck } from '@/components/orders/DetailBits';
import { DRIVER_STEPS, DRIVER_STEP_LABEL } from '@/types/driverLink';
import PaymentsCard from '@/components/orders/PaymentsCard';
import { isCodLoad, missingSentence, paymentsMissing } from '@/types/orderPayment';
import OrderOwnersCard, { OrderOwnersInline } from '@/components/orders/OrderOwnersCard';
import { useAuth } from '@/context/AuthContext';
import { leadSourceLabel, listLeadSources } from '@/lib/leadSources';
import type { LeadSource } from '@/types/leadSource';
import type { OwnerContact } from '@/types/order';
import { useDateFormatters } from '@/lib/useDateFormatters';
import { trackActivity } from '@/lib/attendance';
import OrderPhotos from '@/components/photos/OrderPhotos';
import PhotoLightbox from '@/components/photos/PhotoLightbox';
import LinePhotoCell from '@/components/photos/LinePhotoCell';
import CommodityThumbs, { commodityFaces } from '@/components/photos/CommodityThumbs';
import AddPictureTile from '@/components/photos/AddPictureTile';
import PhotoAdderLayer from '@/components/photos/PhotoAdderLayer';
import { LoadPhotosProvider, useLoadPhotoStore } from '@/components/photos/LoadPhotosContext';
import { updateLoadPhoto } from '@/lib/loadPhotos';
import { itemPhotoRoute, photosForItem } from '@/types/loadPhoto';
import ChangeHistory from '@/components/history/ChangeHistory';
import { OrderCoverThumb } from '@/components/photos/PhotoBits';
import { Bi } from '@/components/spanish/Es';
import { startSaReview } from '@/lib/saRequests';
import OrderLoadCard from '@/components/orders/OrderLoadCard';
import DockWorkCard from '@/components/orders/DockWorkCard';
import { ClientTypeBadges, useClientSnapshot } from '@/components/parties/ClientSnapshotView';
import { SectionHeading, SectionCollapseContext, useSectionCollapseState, revealSection } from '@/components/orders/OrderSection';
import OrderSidePanel, { RailItem } from '@/components/orders/OrderSidePanel';
import { celebrate } from '@/lib/celebrate';
import { reviewChecks, type AgreementParty, type SaRequest } from '@/types/saRequest';
import { CHANGE_ORDER_STATUS_LABEL, type ChangeOrder } from '@/types/changeOrder';
import { bolBlockers, readinessOf, type ReadinessItem } from '@/types/orderReadiness';
import { orderNextSteps } from '@/components/orders/orderNextSteps';

// Sentinel value for the dropdown's "add a new carrier" row. Not a document id,
// so it can never collide with a real carrier.
const NEW_CARRIER = '__new__';

/**
 * What the rail's "Next step" card says at each status. The words say what
 * actually moves the load on, which for most steps is somebody outside the
 * company (the client signing, the driver tapping), not a button here; the
 * button under them is the same advance the header used to carry.
 */
const NEXT_STEP: Partial<Record<OrderStatus, { title: string; text: string }>> = {
  quote:          { title: 'Turn the quote into a booking', text: 'When the client accepts, ask dispatch for the Shipper Agreement (SA).' },
  booked:         { title: 'Get the client’s signature', text: 'Dispatch reviews the load and sends the SA. It moves to Client Signed by itself when the client e-signs.' },
  shipper_signed: { title: 'Get the carrier’s signature', text: 'Send the Dispatch Sheet to the carrier. It moves to Carrier Signed by itself when they e-sign.' },
  carrier_signed: { title: 'Get the load moving', text: 'Send the driver their trip link. It moves to In Transit when they report the pickup.' },
  in_transit:     { title: 'Get it delivered', text: 'The driver taps Delivered on their trip link, with a picture.' },
  delivered:      { title: 'Collect payment', text: 'Record the client’s payment and the driver’s. It moves to Completed by itself once both are recorded.' },
  completed:      { title: 'Load complete', text: 'Delivered, and paid both ways.' },
  cancelled:      { title: 'Cancelled', text: 'This load was cancelled.' },
};

/**
 * Label for the parent-order link.
 *
 * An imported order's document id is `bats-<BATS Id>` and its order number is
 * that same BATS Id, so stripping the prefix gives the number a broker will
 * actually recognise from BATS. Anything else is a Firestore auto-id with no
 * meaning to a reader, so it stays truncated as before.
 */
function parentLabel(parentOrderId: string): string {
  return parentOrderId.startsWith('bats-')
    ? parentOrderId.slice(5)
    : `${parentOrderId.slice(0, 8)}…`;
}

/**
 * The distance API's `calculatedAt` as the order stores it.
 *
 * A Date is what the client SDK turns into a timestamp on write, and what the
 * date formatters read on the way back out, so the value goes in unconverted
 * and the cast is only for the field's declared type.
 */
function laneMilesStamp(iso: string | null | undefined): Timestamp | null {
  return iso ? (new Date(iso) as unknown as Timestamp) : null;
}

function formatCurrency(n: number | undefined): string {
  if (n === undefined || n === null || n === 0) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);
}

interface DriverDetails {
  /** The driver record the previous load was linked to, when it had one. */
  driverId: string | null;
  driverName: string;
  driverPhone: string;
  driverLicenseStoragePath: string | null;
  /** Order the details came from, so the UI can say where they came from. */
  sourceOrderNumber: string;
}

/**
 * Driver details from the most recent other order run with this carrier.
 *
 * Kept now that `drivers` exists, rather than replaced by it: the answer to
 * "who drove this carrier's last load" is a fact about the load, and the
 * carrier's driver list cannot say which of five drivers it was. What changed
 * is that the previous load usually carries a `driverId` too, so the link
 * comes along with the name instead of having to be picked again. Loads
 * predating the drivers collection have none, and prefill the text alone.
 *
 * The page arrives sorted by createdAt desc, so the first hit is the most
 * recent one.
 *
 * Asks for that carrier's recent loads rather than scanning every order in the
 * company — this used to read the whole collection, which is ten thousand
 * documents to answer a question about one carrier. Twenty is enough: a carrier
 * whose last twenty loads all went out with no driver recorded has nothing to
 * prefill from anyway.
 */
async function lastDriverForCarrier(
  carrierId: string,
  excludeOrderId: string
): Promise<DriverDetails | null> {
  const { orders } = await listOrdersPage({ carrierId, limit: 20 }).catch(() => ({ orders: [] as Order[] }));
  const prev = orders.find(
    (o) => o.id !== excludeOrderId && !!o.driverName?.trim()
  );
  if (!prev) return null;
  return {
    driverId:    prev.driverId ?? null,
    driverName:  prev.driverName ?? '',
    driverPhone: prev.driverPhone ?? '',
    driverLicenseStoragePath: prev.driverLicenseStoragePath ?? null,
    sourceOrderNumber: orderDisplayNumber(prev),
  };
}

/**
 * Where a freight line is picked up and delivered, written out the way its
 * pictures are tagged ("Pickup 2 — Acme Steel, Dallas, TX") — or null on a
 * load with one pickup and one delivery, where every line goes the same way.
 * An empty value is a stop the line has not been given yet.
 */
function itemRoute(order: Order, item: CommodityItem): { pickupAt: string; deliverTo: string } | null {
  if (orderPickups(order).length <= 1 && orderDeliveries(order).length <= 1) return null;
  return itemPhotoRoute(order, item);
}

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p data-es className="text-xs font-medium text-gray-500 mb-0.5">{label}</p>
      <p className="text-sm text-gray-900">{value || '—'}</p>
    </div>
  );
}

export default function OrderDetailPage() {
  // Dates are written the way the company setting says — see Settings →
  // Operations → Date Format.
  const { formatDate, formatDateTime, formatDateRange } = useDateFormatters();
  const params   = useParams();
  const orderId  = params.orderId as string;
  const router   = useRouter();
  const { user, can } = useAuth();
  // Bumped after an SA request is made, so its panel reads the new one.
  const [saRefresh, setSaRefresh] = useState(0);
  // Bumped by every SA send, from either button, so the signing-link box
  // shows the link's new state — a resend to the same address changes nothing
  // else the box could key on.
  const [linkRefresh, setLinkRefresh] = useState(0);

  const [refreshingMiles, setRefreshingMiles] = useState(false);
  const [milesNote, setMilesNote]             = useState('');
  // Set when the backfill below finds this order has no mileage and working
  // one out would be billed. The number then waits for a click instead.
  const [milesNeedLookup, setMilesNeedLookup] = useState(false);

  const [order, setOrder]           = useState<Order | null>(null);
  // Why the order could not be opened, when it could not. Kept apart from
  // `order` being null so the page can name the owner instead of claiming the
  // load does not exist — see NoAccessPanel.
  const [noAccess, setNoAccess]     = useState<{
    status: 'missing' | 'denied';
    ownerName: string;
    orderNumber: string;
    owner: OwnerContact | null;
  } | null>(null);
  // Loaded so the order can show its source's current name. Only the id is
  // stored on the order, so a source an admin renames reads correctly here
  // without any order being rewritten.
  const [leadSources, setLeadSources] = useState<LeadSource[]>([]);
  const [suborders, setSuborders]   = useState<Order[]>([]);
  const [carriers, setCarriers]     = useState<Carrier[]>([]);
  // The client, shipper and consignee records, keyed by id, for their phone
  // and email. A record this reader may not open is simply absent: the name
  // still shows and links to the profile, which names the owner to ask.
  const [partyById, setPartyById]   = useState<Record<string, Party>>({});
  const [loading, setLoading]       = useState(true);
  const [advancing, setAdvancing]   = useState(false);
  const [splitting, setSplitting]   = useState(false);
  const [error, setError]           = useState('');
  /*
    The tab comes from the URL when one was named. The Documents screen has
    always linked here with ?tab=documents and this page has always ignored it,
    so following a document landed on Details and left the reader to find the
    file again. Same reason `from` is read below.
  */
  const searchParams = useSearchParams();
  const askedTab     = searchParams.get('tab');
  const [tab, setTab] = useState<'details' | 'documents' | 'pictures' | 'suborders' | 'history'>(
    askedTab === 'documents' || askedTab === 'suborders' || askedTab === 'pictures' || askedTab === 'history'
      ? askedTab : 'details',
  );
  /*
    …and the tab goes back into the URL when it changes, so a refresh (or a
    copied link) reopens the tab the reader was on rather than Details.
    replaceState, not router.replace: it changes the address without a
    navigation, so nothing refetches and the back button is not filled with
    one entry per tab click. Other parameters (`from`) are kept.
  */
  useEffect(() => {
    const url = new URL(window.location.href);
    if (tab === 'details') url.searchParams.delete('tab');
    else url.searchParams.set('tab', tab);
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
  }, [tab]);
  const [lineView, setLineView] = useState<{ itemId: string; photoId: string } | null>(null);

  // The Carrier Agreement review: reloaded on demand, and its status known
  // here so "Request Carrier Agreement" is offered only when none is open.
  const [caRefresh, setCaRefresh] = useState(0);
  const [caStatus, setCaStatus] = useState<string | null>(null);

  /*
   * The rail. Each review reports what it loaded, so the rail can list it as
   * one line and open it in a side panel (OrderSidePanel) rather than every
   * review being a full-width card above the load.
   */
  const [saReq, setSaReq] = useState<SaRequest | null>(null);
  // Whether the SA review has been read yet — so "Request SA again" is not
  // drawn for the moment before an open review arrives to say it is not needed.
  const [saReqLoaded, setSaReqLoaded] = useState(false);
  const [caReq, setCaReq] = useState<SaRequest | null>(null);

  /*
   * The load's pictures, and every way of adding one — see
   * LoadPhotosContext. One list for the whole page, read once when something
   * on screen needs it: the Pictures tab, the freight lines' own pictures on
   * a load with several lines, or the Truck reminder while the Dispatch Sheet
   * review is open (CA_REVIEW_CHECKS asks for one).
   */
  const truckNeeded = !!caReq && (caReq.status === 'open' || caReq.status === 'returned');
  const manyLines = !!order && orderCommodityItems(order).length > 1;
  const onPhotoCover = useCallback((coverPhotoId: string | null, coverThumbUrl: string | null) => {
    setOrder((prev) => (prev ? { ...prev, coverPhotoId, coverThumbUrl } : prev));
    // A new profile picture whose thumbnail the page does not hold (the list
    // was never read): the order has it.
    if (coverPhotoId && !coverThumbUrl) {
      getOrder(orderId)
        .then((access) => { if (access.status === 'ok') setOrder(access.order); })
        .catch(() => {});
    }
  }, [orderId]);
  const photoStore = useLoadPhotoStore(order, {
    wantList: tab === 'pictures' || truckNeeded || (manyLines && (Number(order?.photoCount) || 0) > 0),
    onCoverChange: onPhotoCover,
  });
  const photoCount = photoStore.count;
  const linePhotos = photoStore.photos;
  const truckMissing = truckNeeded && photoStore.loaded && !photoStore.photos.some((p) => p.stage === 'truck');
  const [changeOrder, setChangeOrder] = useState<ChangeOrder | null>(null);
  const [readiness, setReadiness] = useState<ReadinessItem[] | null>(null);
  const [panel, setPanel] = useState<null | 'sa' | 'ca' | 'change' | 'readiness'>(null);
  // Stable, because the side panel refocuses its close button whenever this
  // changes — a new function every render would steal focus from the CC box.
  const closePanel = useCallback(() => setPanel(null), []);
  // The review a "See" link left, so a button can take the reviewer back to
  // it once they have looked. Cleared when any panel opens.
  const [seeFrom, setSeeFrom] = useState<null | 'sa' | 'ca'>(null);
  useEffect(() => { if (panel) setSeeFrom(null); }, [panel]);
  // The change-order email and the edit screen link to #change-order, which
  // used to scroll to the card. It is a panel now, so the link opens it.
  const hashOpened = useRef(false);
  useEffect(() => {
    if (hashOpened.current || !changeOrder) return;
    if (window.location.hash === '#change-order') { hashOpened.current = true; setPanel('change'); }
  }, [changeOrder]);
  // The chat lines about a review (sent back, started) link to #sa-review or
  // #ca-review, which opens that review's panel once it has loaded.
  const reviewHashOpened = useRef(false);
  useEffect(() => {
    if (reviewHashOpened.current) return;
    const h = window.location.hash;
    if (h === '#sa-review' && saReq) { reviewHashOpened.current = true; setPanel('sa'); }
    if (h === '#ca-review' && caReq) { reviewHashOpened.current = true; setPanel('ca'); }
  }, [saReq, caReq]);

  /*
   * Whether "→ Client Signed" may be pressed by hand: only with the client's
   * signed SA uploaded to the load (src/lib/signedSaProof.ts). Asked only
   * while the button would be offered, and again whenever a file or picture
   * may have changed — a tab switch, the picture count, a file saved — so it
   * is not stale after an upload. The save refuses without it regardless.
   */
  const [signedSaCopies, setSignedSaCopies] = useState<number | null>(null);
  // Copies uploaded and not yet verified, so the button can say it is waiting
  // on admin or dispatch rather than on an upload.
  const [signedSaWaiting, setSignedSaWaiting] = useState(0);
  const [carrierSignedWaiting, setCarrierSignedWaiting] = useState(0);
  const [filesVersion, setFilesVersion] = useState(0);
  // Uploaded copies in the Documents tab's two signed-agreement rows, for
  // their Status column. Reported by the slots themselves, which already
  // read the files — no second request.
  const [saUploads, setSaUploads] = useState<number | null>(null);
  const [caUploads, setCaUploads] = useState<number | null>(null);
  // Of those, how many admin or dispatch verified — "Uploaded" alone would
  // read as done while a copy still waits (src/types/signatureRecord.ts).
  const [saVerified, setSaVerified] = useState(0);
  const [caVerified, setCaVerified] = useState(0);
  // The same for the unreviewed slots: the carrier's invoice, and the BOL and
  // client invoice kept from BATS on an imported load (OrderFileSlot).
  const [carrierInvoices, setCarrierInvoices] = useState(0);
  const [bolCopies, setBolCopies] = useState(0);
  const [invoiceCopies, setInvoiceCopies] = useState(0);
  /*
   * A signed copy uploaded, verified, refused or removed. Verifying one writes
   * the signature onto the order itself (src/types/signatureRecord.ts), so the
   * order is read again — one read, only when a copy actually changed.
   */
  const signedCopyChanged = useCallback(() => {
    setFilesVersion((n) => n + 1);
    getOrder(orderId)
      .then((access) => { if (access.status === 'ok') setOrder(access.order); })
      .catch(() => {});
  }, [orderId]);
  const handSignable = Boolean(order && !order.shipperSignedAt
    && (order.status === 'booked' || order.status === 'carrier_assigned'));
  useEffect(() => {
    if (!handSignable) return;
    let live = true;
    fetchSignedSaProof(orderId)
      .then((p) => { if (live) { setSignedSaCopies(p.files + p.photos); setSignedSaWaiting(p.pending); } })
      .catch(() => { if (live) setSignedSaCopies(null); });
    return () => { live = false; };
  }, [handSignable, orderId, tab, photoCount, filesVersion]);

  // The same for "→ Carrier Signed": only with the carrier's signed Carrier
  // Agreement uploaded, while the load waits at Client Signed.
  const [carrierSignedCopies, setCarrierSignedCopies] = useState<number | null>(null);
  const handCarrierSignable = Boolean(order && !order.carrierSignedAt && order.status === 'shipper_signed');
  useEffect(() => {
    if (!handCarrierSignable) return;
    let live = true;
    fetchSignedSaProof(orderId, 'carrier')
      .then((p) => { if (live) { setCarrierSignedCopies(p.files); setCarrierSignedWaiting(p.pending); } })
      .catch(() => { if (live) setCarrierSignedCopies(null); });
    return () => { live = false; };
  }, [handCarrierSignable, orderId, tab, filesVersion]);

  /*
    Where "back" goes. Orders is right for somebody who came from the orders
    list, and wrong for somebody who followed a driver's licence off the
    Documents screen: licences are listed company-wide, so they may well have
    arrived from a load that is not theirs, and the orders list does not contain
    it. Sending them there offers a list they cannot find their way back from.
  */
  const back = searchParams.get('from') === 'documents'
    ? { href: '/dashboard/documents', label: 'Back to Documents' }
    : { href: '/dashboard/orders',    label: 'Back to Orders' };

  // carrier assignment state
  const [assigningCarrier, setAssigningCarrier] = useState(false);
  const [selectedCarrierId, setSelectedCarrierId] = useState('');
  // The driver record this load is linked to, when one was picked. The name
  // and phone below stay the load's own — see the note in src/types/driver.ts.
  const [driverId, setDriverId]       = useState<string | null>(null);
  const [driverName, setDriverName]   = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [driverPhoneRegion, setDriverPhoneRegion] = useState<PhoneRegion | undefined>(undefined);
  const [driverLicensePath, setDriverLicensePath] = useState<string | null>(null);
  const [savingCarrier, setSavingCarrier] = useState(false);
  const [addingCarrier, setAddingCarrier] = useState(false);
  // What the last carrier selection auto-filled, so a later selection can
  // replace its own guess without overwriting anything the user typed.
  const [prefill, setPrefill] = useState<DriverDetails | null>(null);
  const [prefillSource, setPrefillSource] = useState('');
  // Stamps each prefill lookup so a slow one for a carrier the user has since
  // changed away from cannot overwrite a newer answer.
  const prefillRequest = useRef(0);

  // carrier e-sign state
  const [sendingAgreement, setSendingAgreement] = useState(false);
  const [agreementSentTo, setAgreementSentTo]   = useState('');

  // shipper e-sign state
  const [sendingShipperAgreement, setSendingShipperAgreement] = useState(false);
  const [startingSaReview, setStartingSaReview] = useState(false);
  const [startingCaReview, setStartingCaReview] = useState(false);
  const [shipperAgreementSentTo, setShipperAgreementSentTo]   = useState('');

  /*
   * Whether the carrier agreement has already gone out, so a reload shows
   * "sent — Resend" rather than offering a first send that is really a second.
   * The newest link is the live one; unsigned and not cancelled means it is
   * still waiting. Asked only of somebody who can send — nobody else is
   * offered the button — and only while the carrier has not signed.
   */
  const caPending = Boolean(order?.carrierId && !order.carrierSignedAt && can('orders.sendAgreement'));
  useEffect(() => {
    if (!caPending) return;
    let live = true;
    listAgreementVersions(orderId, 'carrier')
      .then((vs) => {
        const latest = vs.find((v) => v.current && !v.revoked && !v.signed);
        if (live && latest) setAgreementSentTo((prev) => prev || latest.sentTo || 'the carrier');
      })
      .catch(() => {});
    return () => { live = false; };
  }, [caPending, orderId, order?.carrierId]);

  // Dispatching without the client's signature. The reason box is open by
  // default rather than a confirm dialog: this is a decision somebody will be
  // asked about later, and typing why is the cheapest moment to record it.
  const [showWaive, setShowWaive]     = useState(false);
  const [waiveReason, setWaiveReason] = useState('');
  const [waiving, setWaiving]         = useState(false);

  // BOL state
  const [generatingBol, setGeneratingBol] = useState(false);
  const [bolUrl, setBolUrl]               = useState<string | null>(null);
  const [showBolPreview, setShowBolPreview] = useState(false);

  /*
   * What stops the BOL being generated — bolBlockers(), the list
   * generateBol() refuses on. Asked once the BOL card is drawn (Booked on)
   * and again whenever something it prints changes, so the red list empties
   * as the fields are filled. The driver's phone and the carrier's own
   * numbers are not in the fingerprint, so they are added to the key.
   */
  const [bolBlocked, setBolBlocked] = useState<ReadinessItem[] | null>(null);
  // The whole list from the same read, for the Next step card — see
  // orderNextSteps(). No second request.
  const [fullReadiness, setFullReadiness] = useState<ReadinessItem[] | null>(null);
  // The load's carrier as the Carrier card holds it, FMCSA result included —
  // fresher than the page's carrier list, which is read once on open and
  // holds active carriers only. See CarrierCompliance's onCarrier.
  const [cardCarrier, setCardCarrier] = useState<Carrier | null>(null);
  // Whether the driver link exists and was opened, for the Carrier card's health checks.
  const [driverLinkState, setDriverLinkState] = useState<DriverLinkState>('loading');
  const bolCardShown = Boolean(order && order.status !== 'quote' && order.status !== 'cancelled');
  const bolReadyKey = order && bolCardShown
    ? `${bolFingerprint(order as unknown as Record<string, unknown>)}|${order.driverPhone ?? ''}|${order.carrierId ?? ''}`
    : null;
  useEffect(() => {
    if (!bolReadyKey) return;
    let live = true;
    fetchOrderReadiness(orderId)
      .then((items) => { if (live) { setBolBlocked(bolBlockers(items)); setFullReadiness(items); } })
      // Not knowing is not a reason to hide the button; the server still refuses.
      .catch(() => { if (live) setBolBlocked(null); });
    return () => { live = false; };
  }, [orderId, bolReadyKey]);
  const bolEditFields = [...new Set((bolBlocked ?? [])
    .map((i) => READINESS_FIX[i.key])
    .flatMap((t) => (t?.kind === 'edit' ? [t.field] : [])))];

  /**
   * A link from the BOL's red list. An order field opens the whole edit
   * screen — no `section`, so every one of them is on it — with each missing
   * field outlined in red (`?missing=`) and the chosen one scrolled to.
   * The carrier and driver live on this page and go through goFix().
   */
  function fixBolField(target: FixTarget) {
    if (target.kind !== 'edit') { goFix(target); return; }
    const missing = bolEditFields.includes(target.field) ? bolEditFields : [target.field, ...bolEditFields];
    router.push(`/dashboard/orders/${orderId}/edit?field=${target.field}&missing=${missing.join(',')}`);
  }

  // invoice state
  const [generatingInvoice, setGeneratingInvoice] = useState(false);
  const [invoiceUrl, setInvoiceUrl]               = useState<string | null>(null);
  const [invoicePath, setInvoicePath]             = useState<string | null>(null);

  // POD state
  const [podPath, setPodPath] = useState<string | null>(null);

  // Coming back from editing one section lands on /orders/{id}#freight, but
  // the browser looks for #freight before the order has loaded and finds
  // nothing. So scroll once, after the cards exist.
  const scrolledRef = useRef(false);
  useEffect(() => {
    if (!order || scrolledRef.current) return;
    scrolledRef.current = true;
    const id = window.location.hash.slice(1);
    const el = id ? document.getElementById(id) : null;
    // A folded section opens first, or there is nothing to scroll to.
    revealSection(el);
    el?.scrollIntoView({ block: 'start' });
  }, [order]);

  // The Details tab's sections fold to a one-line summary. Remembered per
  // viewer in this browser, the same on every order.
  const sectionFold = useSectionCollapseState('ttms.orderSections');

  // The client's type and history. Fetched here, once, because the General
  // card shows it and its folded heading shows the type tag.
  const clientSnap = useClientSnapshot(order && partyById[order.clientId ?? ''] ? order.clientId : null);

  /**
   * A "Fix" link in one of the reviews. Order fields open the edit screen on
   * the field itself; the carrier, its driver and the truck pictures live on
   * this page, so those switch tab, open the Carrier form when the driver is
   * what is missing, and scroll there once it has been drawn.
   */
  const [fixScroll, setFixScroll] = useState<string | null>(null);
  // Set by a "See" link: the element scrolled to is lit up for a moment.
  const flashRef = useRef<string | null>(null);
  useEffect(() => {
    if (!fixScroll) return;
    const el = document.getElementById(fixScroll);
    revealSection(el);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (el && flashRef.current === fixScroll) {
      const ring = ['ring-2', 'ring-brand-400', 'ring-offset-2', 'transition-shadow'];
      el.classList.add(...ring);
      window.setTimeout(() => el.classList.remove(...ring), 2500);
    }
    flashRef.current = null;
    setFixScroll(null);
  }, [fixScroll, tab, assigningCarrier]);

  function fixFromPanel(target: FixTarget) {
    setPanel(null);
    goFix(target);
  }

  /**
   * A "See" link in a review: close the panel, show the card that holds the
   * answer — unfolded, scrolled to and lit up — and leave a button to go back.
   * Nothing opens to edit; that is what Fix is for.
   */
  function seeFromPanel(from: 'sa' | 'ca', target: SeeTarget) {
    setPanel(null);
    const anchor = target.tab === 'pictures' ? 'order-tabs' : target.anchor;
    setTab(target.tab);
    flashRef.current = target.tab === 'pictures' ? null : anchor;
    setFixScroll(anchor);
    setSeeFrom(from);
  }

  function goFix(target: FixTarget) {
    if (target.kind === 'edit') {
      router.push(`/dashboard/orders/${orderId}/edit?section=${target.section}&field=${target.field}`);
    } else if (target.kind === 'client') {
      router.push(order?.clientId
        ? `/dashboard/parties/${order.clientId}`
        : `/dashboard/orders/${orderId}/edit?section=general&field=client`);
    } else if (target.kind === 'pictures') {
      setTab('pictures');
      setFixScroll('order-tabs');
    } else if (target.kind === 'clientConfirmation') {
      setTab('details');
      setFixScroll('client-confirmation');
    } else {
      setTab('details');
      if (target.editor && !assigningCarrier) openCarrierAssign();
      setFixScroll('carrier');
    }
  }

  // Stops the backfill below from re-running and re-writing on every render
  // that produces a new `order` object.
  const backfilledRef = useRef<string | null>(null);

  /**
   * Re-reads the order after its owners or broker change, so the names, the
   * broker default and the Owners card come back as the server worked them
   * out. Only the ownership fields are taken, so an edit in progress
   * elsewhere on the page is not overwritten by the read.
   */
  async function refreshOwners() {
    const fresh = await getOrder(orderId).catch(() => null);
    if (fresh?.status !== 'ok') return;
    setOrder((prev) => (prev ? {
      ...prev,
      owners: fresh.order.owners,
      brokerUid: fresh.order.brokerUid,
      brokerName: fresh.order.brokerName,
      assignedToUids: fresh.order.assignedToUids,
      assignedToGroupIds: fresh.order.assignedToGroupIds,
      assignedToEmails: fresh.order.assignedToEmails,
    } : prev));
  }

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const [access, cs, subs, srcs] = await Promise.all([
          getOrder(orderId),
          listCarriers(),
          // Just this order's suborders. Fetching every order in the company
          // and filtering to the two or three underneath this one cost about
          // seventeen seconds on a collection this size.
          listOrdersPage({ parentOrderId: orderId }),
          listLeadSources(),
        ]);
        const o = access.status === 'ok' ? access.order : null;
        setNoAccess(
          access.status === 'ok'
            ? null
            : {
                status:      access.status,
                ownerName:   access.status === 'denied' ? access.ownerName   : '',
                orderNumber: access.status === 'denied' ? access.orderNumber : '',
                owner:       access.status === 'denied' ? access.owner       : null,
              },
        );
        setOrder(o);
        setLeadSources(srcs);
        setCarriers(cs.filter((c) => c.isActive));
        if (o) {
          setSuborders(subs.orders);
          setInvoicePath(o.invoiceStoragePath ?? null);
          setPodPath(o.podStoragePath ?? null);
        }
        // Both links come from /api/orders/{id}/document, which re-checks who
        // may see this order before signing a URL. The generation routes hand
        // back a URL of their own, but only to the finance and admin accounts
        // allowed to press the button.
        if (o?.bolStoragePath && user) {
          orderDocumentUrl(orderId, 'bol')
            .then((u) => { if (u) setBolUrl(u); })
            .catch(() => {});
        }
        if (o?.invoiceStoragePath && user) {
          orderDocumentUrl(orderId, 'invoice')
            .then((u) => { if (u) setInvoiceUrl(u); })
            .catch(() => {});
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : 'Failed to load order');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [orderId, user]);

  // Looked up by id rather than loaded with listParties(): three documents
  // instead of every party this user can see. Keyed on the ids so an edit
  // that swaps the consignee re-reads it. Each read goes through the same
  // ownership check as the party page — seeing the load does not by itself
  // entitle anyone to the client's contact details.
  const clientId    = order?.clientId    ?? '';
  const shipperId   = order?.shipperId   ?? '';
  const consigneeId = order?.consigneeId ?? '';
  // The extra stops' parties, as one string so the effect re-runs only when
  // the set of them changes rather than on every render.
  const stopIds = (order?.stopPartyIds ?? []).join(',');
  useEffect(() => {
    const ids = [...new Set([clientId, shipperId, consigneeId, ...stopIds.split(',')].filter(Boolean))];
    if (!ids.length) { setPartyById({}); return; }
    let cancelled = false;
    Promise.all(ids.map((id) => getParty(id).catch(() => null))).then((results) => {
      if (cancelled) return;
      const next: Record<string, Party> = {};
      for (const r of results) if (r?.status === 'ok') next[r.party.id] = r.party;
      setPartyById(next);
    });
    return () => { cancelled = true; };
  }, [clientId, shipperId, consigneeId, stopIds]);

  /**
   * Fill in the distance for an order that has none — one created before this
   * feature, or whose addresses were completed after it was saved. Written
   * back so the number stays fixed to what the broker saw, rather than moving
   * if the estimate is retuned or the method is switched later.
   *
   * Runs once per order, and never bills: under Google Routes it is answered
   * only if the lane is already in the cache, and otherwise puts the button
   * below on screen rather than spending money on somebody merely opening a
   * load. See /api/route-distance.
   */
  useEffect(() => {
    if (!order || order.laneMiles !== null && order.laneMiles !== undefined) return;
    if (!tripAddresses(order).every(isRoutableAddress)) return;
    if (backfilledRef.current === order.id) return;
    backfilledRef.current = order.id;

    let cancelled = false;
    (async () => {
      const result = await fetchTripDistance(tripAddresses(order));
      if (cancelled) return;
      if (result.status === 'needs_lookup') { setMilesNeedLookup(true); return; }
      if (result.status !== 'ok') return;
      const patch = {
        laneMiles: result.miles,
        laneMilesSource: result.source,
        laneMilesAt: laneMilesStamp(result.calculatedAt),
      };
      setOrder((prev) => (prev ? { ...prev, ...patch } : prev));
      // Best-effort: showing the distance matters more than storing it, and a
      // failed write just means the next viewer works it out again.
      updateOrder(order.id, patch).catch(() => {});
    })();
    return () => { cancelled = true; };
  }, [order]);

  /**
   * Work out the mileage for an order that has none, on request.
   *
   * Only reachable under Google Routes, and only for a lane nobody has looked
   * up before — anything cheaper the backfill above has already filled in. Not
   * admin-only, unlike the recheck below: this fills a blank rather than
   * replacing a number, and until the button existed simply opening the load
   * did it unasked. The cost is said out loud beside the button instead.
   */
  async function handleLookUpMiles() {
    if (!order) return;

    setRefreshingMiles(true);
    setMilesNote('');
    const result = await fetchTripDistance(tripAddresses(order), true);
    setRefreshingMiles(false);

    if (result.status !== 'ok') {
      setMilesNote(
        result.status === 'error' ? result.message : 'Could not work out a distance for this lane.',
      );
      return;
    }

    setMilesNeedLookup(false);
    const patch = {
      laneMiles: result.miles,
      laneMilesSource: result.source,
      laneMilesAt: laneMilesStamp(result.calculatedAt),
    };
    setOrder((prev) => (prev ? { ...prev, ...patch } : prev));
    // Best-effort, as in the backfill: the number on screen matters more than
    // the write, and the lane is in Google's cache now either way.
    updateOrder(order.id, patch).catch(() => {});
  }

  /**
   * Ask Google for this lane again, overwriting what was stored.
   *
   * Admin only and never automatic: a stored mileage is normally permanent, so
   * this is the deliberate way to correct one somebody believes has gone stale.
   * It bills a lookup, hence the confirm. Only this order is updated — other
   * orders already on this lane keep the number they were quoted on, which is
   * the point of storing it per order in the first place.
   */
  async function handleRefreshMiles() {
    if (!order || !user) return;

    // One lookup per leg. A load with extra stops is rechecked leg by leg, the
    // same lanes the trip distance was added up from — see fetchTripDistance.
    const stops = tripAddresses(order);
    const legs = stops.slice(1).map((to, i) => [stops[i], to] as const);

    const ok = window.confirm(
      legs.length === 1
        ? 'Ask Google for this lane again?\n\n'
          + 'This charges for one lookup and replaces the mileage stored for this '
          + 'order. Other orders on the same lane keep their current mileage.'
        : `Ask Google for every leg of this trip again?\n\n`
          + `This load has ${stops.length} stops, so this charges for ${legs.length} lookups, `
          + 'and replaces the mileage stored for this order. Other orders keep their current mileage.',
    );
    if (!ok) return;

    setRefreshingMiles(true);
    setMilesNote('');
    try {
      const idToken = await user.getIdToken();
      let miles = 0;
      let calculatedAt: string | null = null;
      // One at a time, so a leg Google cannot route stops the rest from being
      // bought for a total that would not be saved anyway.
      for (const [from, to] of legs) {
        const res = await fetch('/api/route-distance/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
          body: JSON.stringify({ origin: from, destination: to, orderId: order.id }),
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? 'Refresh failed');
        miles += body.miles as number;
        calculatedAt = calculatedAt ?? (body.calculatedAt as string | null);
      }
      const previousMiles = order.laneMiles ?? null;

      const patch = {
        laneMiles: miles,
        laneMilesSource: 'routes' as const,
        // Moves with the number: the point of a recheck is that the figure is
        // as of now, and a date left behind would say the opposite.
        laneMilesAt: laneMilesStamp(calculatedAt),
      };
      setOrder((prev) => (prev ? { ...prev, ...patch } : prev));
      await updateOrder(order.id, patch);

      setMilesNote(
        previousMiles === null || previousMiles === miles
          ? 'Rechecked — unchanged.'
          : `Updated from ${previousMiles} mi.`,
      );
    } catch (e: unknown) {
      setMilesNote(e instanceof Error ? e.message : 'Refresh failed');
    } finally {
      setRefreshingMiles(false);
    }
  }

  function openCarrierAssign() {
    setSelectedCarrierId(order?.carrierId ?? '');
    setDriverId(order?.driverId ?? null);
    setDriverName(order?.driverName ?? '');
    setDriverPhone(order?.driverPhone ?? '');
    setDriverPhoneRegion(order?.driverPhoneRegion);
    setDriverLicensePath(order?.driverLicenseStoragePath ?? null);
    setPrefill(null);
    setPrefillSource('');
    setAssigningCarrier(true);
  }

  function handleCarrierSelect(e: React.ChangeEvent<HTMLSelectElement>) {
    if (e.target.value === NEW_CARRIER) {
      // Leave the select on its previous value — the new carrier is only
      // selected once it actually saves, so cancelling changes nothing.
      setAddingCarrier(true);
      return;
    }
    const carrierId = e.target.value;
    setSelectedCarrierId(carrierId);
    // A driver belongs to one carrier, so the link cannot survive the carrier
    // changing. The typed name and phone are left alone — applyDriverPrefill
    // decides those, and they may well be right.
    if (carrierId !== selectedCarrierId) setDriverId(null);
    if (!carrierId) {
      applyDriverPrefill(null);
      return;
    }
    // The lookup is a round trip now, so a fast second change must not be
    // overwritten by a slow first one landing late.
    const mine = ++prefillRequest.current;
    void lastDriverForCarrier(carrierId, orderId).then((found) => {
      if (mine === prefillRequest.current) applyDriverPrefill(found);
    });
  }

  /**
   * Fill the driver fields from the carrier's last load.
   *
   * Only fields that are empty, or that still hold the previous selection's
   * guess, are touched — anything the user typed themselves survives a change
   * of carrier.
   */
  function applyDriverPrefill(next: DriverDetails | null) {
    const isOursOrEmpty = (value: string, previous: string | undefined) =>
      value.trim() === '' || (previous !== undefined && value === previous);

    if (isOursOrEmpty(driverName, prefill?.driverName)) {
      setDriverName(next?.driverName ?? '');
      // The link travels with the name, never on its own: a driverId beside a
      // name the user typed themselves would file this load under the wrong
      // driver.
      setDriverId(next?.driverId ?? null);
    }
    if (isOursOrEmpty(driverPhone, prefill?.driverPhone)) {
      setDriverPhone(next?.driverPhone ?? '');
    }
    if (driverLicensePath === null || driverLicensePath === prefill?.driverLicenseStoragePath) {
      setDriverLicensePath(next?.driverLicenseStoragePath ?? null);
    }

    setPrefill(next);
    setPrefillSource(next?.sourceOrderNumber ?? '');
  }

  /**
   * Fill the driver fields from a record on the carrier.
   *
   * Overwrites whatever is in them, unlike the prefill above: this one is an
   * explicit choice rather than a guess, so the guess-preserving rules would
   * only get in the way. Choosing "not from this carrier's list" clears the
   * link and leaves the text for whoever is typing it.
   */
  function handleDriverPick(choice: DriverChoice) {
    setDriverId(choice.driverId);
    if (!choice.driverId) return;
    setDriverName(choice.driverName);
    setDriverPhone(choice.driverPhone);
    setDriverPhoneRegion(choice.driverPhoneRegion);
    // Only if the record has one — a driver with no licence on file must not
    // wipe a licence already uploaded against this load.
    if (choice.driverLicenseStoragePath) setDriverLicensePath(choice.driverLicenseStoragePath);
    setPrefill(null);
    setPrefillSource('');
  }

  function handleCarrierCreated(carrier: Carrier) {
    // The quick-add can also hand back a carrier that was already here, when
    // the FMCSA lookup found it — so only add it to the list if it is new.
    setCarriers((prev) =>
      prev.some((c) => c.id === carrier.id)
        ? prev
        : [...prev, carrier].sort((a, b) => a.companyName.localeCompare(b.companyName))
    );
    setSelectedCarrierId(carrier.id);
    // A carrier created just now has no past loads to inherit a driver from.
    applyDriverPrefill(null);
    setAddingCarrier(false);
  }

  async function handleSaveCarrier() {
    if (!order) return;
    setSavingCarrier(true);
    setError('');
    try {
      const carrier = carriers.find((c) => c.id === selectedCarrierId);
      const patch = {
        carrierId:   selectedCarrierId || null,
        carrierName: carrier?.companyName ?? '',
        // Kept only while the name still matches the record it came from.
        // Typing over the name means a different person is driving, and a
        // stale link would put this load on the wrong driver's history.
        driverId:    driverId && driverName.trim() ? driverId : null,
        driverName:  driverName.trim(),
        driverPhone: driverPhone.trim(),
        driverPhoneRegion: phoneRegionOf(driverPhoneRegion),
        driverLicenseStoragePath: driverLicensePath,
      };
      await updateOrder(orderId, patch);
      // A new carrier: the save switched off the old carrier's link, so the
      // section goes back to a first send, and the versions list refetches.
      const carrierChanged = patch.carrierId !== (order.carrierId ?? null);
      setOrder({ ...order, ...patch });
      if (carrierChanged) {
        setAgreementSentTo('');
        setCaRefresh((n) => n + 1);
        // The save may also have cleared the old carrier's signature and
        // stepped the status back (planPartySwap in orderWrites.ts), which
        // the patch above knows nothing about — read the order as saved.
        const fresh = await getOrder(orderId).catch(() => null);
        if (fresh?.status === 'ok') setOrder(fresh.order);
      }
      setAssigningCarrier(false);
      // The carrier is the single most asked-about fact on a load, so it is
      // the one worth the room hearing without anybody having to say it.
      void announceOrderEvent(orderId, 'carrier');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to assign carrier');
    } finally {
      setSavingCarrier(false);
    }
  }

  async function handleSendAgreement() {
    if (!order || !user) return;
    setSendingAgreement(true);
    setError('');
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/orders/${orderId}/send-agreement`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Failed to send');
      setAgreementSentTo(body.sentTo ?? 'carrier');
      trackActivity('agreementsSent');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to send agreement');
    } finally {
      setSendingAgreement(false);
      // The versions list and the review record both gained a send.
      setCaRefresh((n) => n + 1);
    }
  }

  /*
   * Resending, for a client or carrier who lost the email, never got it, or
   * let the link run out. Asked first because it emails somebody outside the
   * company. The two differ underneath, and the question says how: the
   * client's link is the same one with seven more days, while the carrier
   * gets a new link and the old one stops working (see send-agreement).
   */
  function resendShipperAgreement() {
    if (!confirm(`Email the load confirmation to the client again${shipperAgreementSentTo ? ` (${shipperAgreementSentTo})` : ''}?

`
      + 'It is the same link, and it will work for another seven days.')) return;
    void handleSendShipperAgreement();
  }

  function resendAgreement() {
    if (!confirm(`Email the dispatch sheet to the carrier again${agreementSentTo ? ` (${agreementSentTo})` : ''}?

`
      + 'They get a new link with the load as it is now. The link sent before stops working.')) return;
    void handleSendAgreement();
  }

  async function handleSendShipperAgreement() {
    if (!order || !user) return;
    setSendingShipperAgreement(true);
    setError('');
    try {
      const idToken = await user.getIdToken();
      const res  = await fetch(`/api/orders/${orderId}/send-shipper-agreement`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Failed to send');
      setShipperAgreementSentTo(body.sentTo ?? 'shipper');
      trackActivity('agreementsSent');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to send shipper agreement');
    } finally {
      setSendingShipperAgreement(false);
      // Also after a refusal: "the order changed" puts the link on hold and
      // opens a review, and the box should say so straight away.
      setLinkRefresh((n) => n + 1);
      setSaRefresh((n) => n + 1);
    }
  }

  /*
   * "Send for Client Signature" opens the SA review rather than emailing the
   * client (2026-11-12): the same checks a broker's Request SA gets, so
   * nothing goes out with a gap in it. The route tells the broker in the
   * load's room that it has started. An open review is simply opened.
   */
  async function handleStartSaReview() {
    setStartingSaReview(true);
    setError('');
    try {
      await startSaReview(orderId);
      setSaRefresh((n) => n + 1);
      setPanel('sa');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Could not start the review');
    } finally {
      setStartingSaReview(false);
    }
  }

  /*
   * The carrier's version (2026-11-16): the Dispatch Sheet box's "Send for
   * Signature" used to email the carrier with no review. Admin and dispatch
   * now open the Rate Con review from it; the sheet goes out from there.
   */
  async function handleStartCaReview() {
    setStartingCaReview(true);
    setError('');
    try {
      await startSaReview(orderId, 'carrier');
      setCaRefresh((n) => n + 1);
      setPanel('ca');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Could not start the review');
    } finally {
      setStartingCaReview(false);
    }
  }

  async function handleWaiveSignature() {
    if (!order || !user) return;
    setWaiving(true);
    setError('');
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/orders/${orderId}/waive-signature`, {
        method:  'POST',
        headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
        body:    JSON.stringify({ reason: waiveReason.trim() }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Failed to dispatch without a signature');
      // Written into local state as a truthy stand-in for the server's
      // timestamp. Only `clientSignatureSatisfied()` reads it here, and it asks
      // whether there is one — the order is refetched on the next visit.
      setOrder({
        ...order,
        signatureWaivedAt:     body.signatureWaivedAt as unknown as Timestamp,
        signatureWaivedByName: body.signatureWaivedByName ?? null,
        signatureWaivedReason: body.signatureWaivedReason ?? null,
        signatureWaived:       true,
      });
      setShowWaive(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to dispatch without a signature');
    } finally {
      setWaiving(false);
    }
  }

  /**
   * Only ever pressed. Saving the order no longer redraws the BOL behind
   * anybody's back — the card says when it is out of date instead
   * (`bolOutdated()`), and regenerating keeps the one it replaces.
   */
  async function handleGenerateBol() {
    const base = order;
    if (!base || !user) return;
    setGeneratingBol(true);
    setError('');
    try {
      const idToken = await user.getIdToken();
      const res  = await fetch(`/api/orders/${orderId}/bol`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const body = await res.json();
      // Refused for blanks: the red list on the card says which, so the
      // page-wide error would only repeat it.
      if (res.status === 409 && Array.isArray(body.missing)) {
        setBolBlocked((body.missing as { key: string; label: string }[])
          .map((m) => ({ key: m.key, label: m.label, doc: 'bol' as const, ok: false })));
        return;
      }
      if (!res.ok) throw new Error(body.error ?? 'Failed to generate BOL');
      setBolUrl(body.url);
      setOrder({ ...base, bolStoragePath: body.path, bolFingerprint: body.fingerprint });
      // Shown in the page rather than a new tab: a tab opened after the
      // generate round trip is what pop-up blockers stop.
      setShowBolPreview(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to generate BOL');
    } finally {
      setGeneratingBol(false);
    }
  }

  async function handleGenerateInvoice() {
    if (!order || !user) return;
    setGeneratingInvoice(true);
    setError('');
    try {
      const idToken = await user.getIdToken();
      const res  = await fetch(`/api/orders/${orderId}/invoice`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Failed to generate invoice');
      setInvoiceUrl(body.url);
      setInvoicePath(body.path);
      setOrder({ ...order, invoiceStoragePath: body.path });
      window.open(body.url, '_blank');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to generate invoice');
    } finally {
      setGeneratingInvoice(false);
    }
  }

  async function handlePodUploaded(path: string | null) {
    // Saved before the View link appears. The link asks the server for the
    // file by order id, so it has nothing to resolve until the path is on the
    // order — showing it any earlier would offer a download that 404s.
    await updateOrder(orderId, { podStoragePath: path }).catch(() => {});
    setPodPath(path);
    if (order) setOrder({ ...order, podStoragePath: path });
    void announceOrderEvent(orderId, 'pod');
  }

  async function handleAdvance() {
    if (!order) return;
    const next = STATUS_NEXT[order.status];
    if (!next) return;
    /*
     * Client Signed by hand is allowed — a client who signed on paper or by
     * email — but it is not an e-signature, and says so before it happens.
     * It records who pressed it, in the change log, and nothing else: the
     * carrier agreement still asks clientSignatureSatisfied(), which reads
     * the signature or a waiver and never the status.
     */
    if (next === 'shipper_signed' && !order.shipperSignedAt && !confirm(
      'Mark this load as Client Signed?\n\n'
      + 'The client has not signed electronically. This goes on the change log under your name, '
      + 'with the signed Shipper Agreement (SA) you uploaded as the proof. To send the dispatch sheet you will still '
      + 'need the client’s e-signature or a waiver.',
    )) return;
    if (next === 'carrier_signed' && !order.carrierSignedAt && !confirm(
      'Mark this load as Carrier Signed?\n\n'
      + 'The carrier has not signed electronically. This goes on the change log under your name, '
      + 'with the signed Dispatch Sheet you uploaded as the proof.',
    )) return;
    setAdvancing(true);
    try {
      await updateOrderStatus(orderId, next);
      setOrder({ ...order, status: next });
      // The two moments worth a moment: only for the person who pressed it.
      if (next === 'delivered' || next === 'completed') celebrate(next === 'completed' ? 160 : 100);
      // After the write, never before it, and never awaited into the same
      // try: the status is what matters and the announcement is a courtesy.
      void announceOrderEvent(orderId, 'status');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to update status');
    } finally {
      setAdvancing(false);
    }
  }

  async function handleCreateSuborder() {
    if (!order || !user) return;
    setSplitting(true);
    try {
      const id = await createOrder({
        clientId:      order.clientId ?? '',
        clientName:    order.clientName ?? '',
        shipperId:     order.shipperId ?? '',
        shipperName:   order.shipperName ?? '',
        consigneeId:   order.consigneeId ?? '',
        consigneeName: order.consigneeName ?? '',
        parentOrderId: orderId,
        status:       'quote',
        commodity:    order.commodity,
        // A suborder is a split of the parent's freight — which pieces go on it
        // is exactly what the broker is about to decide, so it starts empty
        // rather than duplicating the whole load.
        commodities:  [],
        pieces:       1,
        weight:       0,
        origin:       order.origin,
        destination:  order.destination,
        // The whole route, extra stops included, so the copied mileage below
        // still describes it. Their dates are left for dispatch, as the first
        // pickup's and delivery's are.
        extraPickups:    (order.extraPickups ?? []).map((s) => ({ ...s, date: null, dateEnd: null })),
        extraDeliveries: (order.extraDeliveries ?? []).map((s) => ({ ...s, date: null, dateEnd: null })),
        routeMapUrl:  order.routeMapUrl ?? '',
        // Same origin and destination as the parent, so the same lane — and
        // under Google Routes, no reason to buy the identical lookup twice.
        laneMiles:       order.laneMiles ?? null,
        laneMilesSource: order.laneMilesSource ?? null,
        // The same number, so the same date it was worked out — not today.
        // Through toDate() because the parent came over the API, where a
        // timestamp arrives as `{_seconds}` and would save back as a map.
        laneMilesAt:     toDate(order.laneMilesAt) as unknown as Timestamp | null,
        // The client's earliest-pickup constraint applies to the whole load, so
        // it carries onto a split. The scheduled dates do not — those are for
        // dispatch to set per suborder.
        firstAvailablePickup: order.firstAvailablePickup ?? null,
        pickupDate:   null,
        deliveryDate: null,
        pickupDateEnd:   null,
        deliveryDateEnd: null,
        carrierId:    null,
        carrierName:  '',
        driverName:   '',
        driverPhone:  '',
        driverLicenseStoragePath: null,
        bolStoragePath: null,
        invoiceStoragePath: null,
        podStoragePath: null,
        agreedRate:   0,
        brokerFee:    0,
        carrierPay:   0,
        notes:        '',
        // The instructions are about the freight and the client, which a
        // split keeps, so they carry over to be edited rather than retyped.
        // What the client added when signing does not: it belongs to the
        // signature on the parent, and the suborder has none yet.
        carrierInstructions: order.carrierInstructions ?? '',
        clientInstructions:  order.clientInstructions ?? '',
        batsId:             null,
        vehicles:           order.vehicles || '',
        transportType:      order.transportType || '',
        assignedTo:         '',
        // A suborder is part of the same load, so it inherits the parent's
        // owners rather than starting closed. The splitter is added too — they
        // may be dispatch acting on someone else's order, and would otherwise
        // lose sight of the suborder the moment they created it.
        assignedToUids:     [...new Set([...(order.assignedToUids ?? []), user.uid])],
        assignedToGroupIds: order.assignedToGroupIds ?? [],
        assignedToEmails:   order.assignedToEmails ?? [],
        // Same client as the parent, so the same mirrored client owners.
        clientOwnerUids:     order.clientOwnerUids     ?? [],
        clientOwnerGroupIds: order.clientOwnerGroupIds ?? [],
        // A split came from wherever the parent load came from, so it inherits
        // the attribution rather than starting unattributed.
        sourceId:           order.sourceId ?? null,
        sourceName:         order.sourceName ?? '',
        dispatchedAt:       null,
        pickedUpAt:         null,
        deliveredAt:        null,
        carrierSignedAt:    null,
        carrierSignerName:  null,
        carrierSignerIp:    null,
        shipperSignedAt:    null,
        shipperSignerName:  null,
        shipperSignerIp:    null,
        partyApprovals:     [],
        signatureWaivedAt:     null,
        signatureWaivedByUid:  null,
        signatureWaivedByName: null,
        signatureWaivedReason: null,
        signatureWaived:       false,
        createdBy:    user.uid,
      });
      router.push(`/dashboard/orders/${id}`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to create suborder');
      setSplitting(false);
    }
  }

  /*
   * Where the two agreements stand, as the cards ask it.
   *
   * Both are written against the signature fields rather than the status,
   * because the status is one value and the two signatures now come back in
   * whichever order the load takes — a waived load can have its carrier sign
   * days before the client does, and reading `status === 'carrier_signed'`
   * would hide a card the moment the other signature landed.
   */
  const clientConfirmationStarted =
    !!order && !['quote', 'cancelled'].includes(order.status);

  /*
   * "Request SA again" — a load past the quote whose SA has to go out again
   * and nobody is reviewing it: dispatch sent the update back, or the load has
   * never had a review (a signature from an uploaded copy has no link for a
   * change to hold, so nothing opens on its own). While a review is open or
   * sent, dispatch already has it; once one is done, a later change opens a
   * fresh one by itself. The route checks the status again.
   */
  /*
   * Also on a quote whose request was sent back (2026-11-12): sending a first
   * request back returns the load to Quote, and the broker reading "fix it,
   * then request it again" in the review needs the button right there, not
   * only on the next-step card. On a quote it is the ordinary first request
   * and books the load again.
   */
  const saReturnedOnQuote = order?.status === 'quote' && saReq?.status === 'returned';
  const requestSaAgain = order && saReqLoaded && can('orders.create')
    && !['cancelled', 'completed'].includes(order.status)
    && (order.status !== 'quote' || saReturnedOnQuote)
    && (!saReq || saReq.status === 'returned') ? (
      <RequestSaButton again={order.status !== 'quote'} orderId={orderId}
        owners={order.owners}
        createdBy={order.createdBy}
        onBrokerChanged={() => void refreshOwners()}
        onRequested={() => {
          setOrder((prev) => (prev && prev.status === 'quote' ? { ...prev, status: 'booked' } : prev));
          setSaRefresh((n) => n + 1);
        }} />
    ) : null;
  const awaitingCarrierSignature =
    !!order && !['quote', 'booked', 'cancelled'].includes(order.status) && !order.carrierSignedAt;

  if (loading) return (
    <div className="flex justify-center py-20">
      <div className="w-8 h-8 border-4 border-brand-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  if (!order) return (
    <NoAccessPanel
      kind="order"
      status={noAccess?.status ?? 'missing'}
      ownerName={noAccess?.ownerName}
      recordNumber={noAccess?.orderNumber}
      owner={noAccess?.owner}
      // Where they came from, not where orders live. Somebody who followed a
      // driver's licence off the Documents screen has no business being sent
      // to a list of loads they mostly cannot open — see cameFrom.
      backHref={back.href}
      backLabel={back.label}
      // Only offered on a denial: there is nobody to ask about a load that has
      // been deleted.
      onRequest={
        noAccess?.status === 'denied'
          ? async (reason) => { await requestOrderAccess(orderId, reason); }
          : undefined
      }
      grantNote="If approved, you will be able to open this load for as long as the owner allows. It does not make you an owner of it."
    />
  );

  const nextStatus  = STATUS_NEXT[order.status];
  const milesAtNote = laneMilesAtNote(order.laneMilesSource, formatDateTime(order.laneMilesAt, ''));
  const bolIsOutdated = bolOutdated(order as unknown as Record<string, unknown>);
  const canRegenerateBol = can('orders.bol')
    && ['carrier_signed', 'shipper_signed', 'in_transit', 'delivered', 'completed'].includes(order.status);
  const bolIsBlocked = Boolean(bolBlocked?.length);


  // Why the advance button cannot be pressed yet, said on the card rather than
  // only in a tooltip nobody hovers. Same tests as before: by hand, Client
  // Signed needs the signed SA uploaded and verified, Carrier Signed the
  // signed Dispatch Sheet, and Completed both payments.
  const needsSa = nextStatus === 'shipper_signed' && handSignable && !signedSaCopies;
  const needsCa = nextStatus === 'carrier_signed' && handCarrierSignable && !carrierSignedCopies;
  const unpaid = nextStatus === 'completed' ? paymentsMissing(order) : [];
  const advanceBlocked = needsSa || needsCa || unpaid.length > 0;
  const blockedReason = unpaid.length ? missingSentence(unpaid, isCodLoad(order)) : needsSa
    ? signedSaWaiting
      ? 'The signed Shipper Agreement (SA) uploaded to this load is waiting for admin or dispatch to verify it.'
      : 'Upload the client’s signed Shipper Agreement (SA) first, in Client Confirmation or under Documents → Signed Shipper Agreement (SA), and have admin or dispatch verify it. It moves on its own when the client e-signs.'
    : needsCa
      ? carrierSignedWaiting
        ? 'The signed Dispatch Sheet uploaded to this load is waiting for admin or dispatch to verify it.'
        : 'Upload the carrier’s signed Dispatch Sheet first, in the Carrier section or under Documents → Signed Dispatch Sheet, and have admin or dispatch verify it. It moves on its own when the carrier e-signs.'
      : '';
  const step = NEXT_STEP[displayStatus(order.status)];
  // What is actually in the way, worst first (orderNextSteps). When there is
  // anything, the card leads with it and the status sentence waits: telling
  // somebody to send the driver's link on a load whose dates have gone by and
  // whose carrier FMCSA has pulled was the card being confidently wrong.
  const assignedCarrier = !order.carrierId ? null
    : cardCarrier?.id === order.carrierId ? cardCarrier
    : carriers.find((c) => c.id === order.carrierId) ?? null;
  const issues = orderNextSteps(order, {
    readiness: fullReadiness ?? readiness,
    carrier: assignedCarrier ? { fmcsa: assignedCarrier.fmcsa, mc: assignedCarrier.mc } : null,
    saReq,
    caReq,
  });
  const lead = issues[0];

  // The rail's open items. Each review is listed only while somebody still has
  // something to do on it; once it is done its line goes, and what was checked
  // stays where it always was — the verification record beside Client
  // Confirmation and Carrier, and the History tab.
  const reviewItem = (r: SaRequest | null, party: AgreementParty, key: 'sa' | 'ca') => {
    if (!r || r.status === 'done') return null;
    const checks = reviewChecks(party);
    const ticked = checks.filter((c) => r.checks[c.key]).length;
    const what = party === 'carrier' ? 'Dispatch Sheet' : 'SA';
    const title = `${what} ${r.reason === 'changed' ? 'update' : 'review'}`;
    if (r.status === 'returned') {
      return (
        <RailItem key={key} title={title} icon={Undo2} tone="amber" onOpen={() => setPanel(key)}
          sub={`Sent back by ${r.returnedByName ?? 'dispatch'}`} />
      );
    }
    return (
      <RailItem key={key} title={title} done={ticked} total={checks.length} onOpen={() => setPanel(key)}
        sub={r.status === 'sent'
          ? `Sent to ${r.sentTo ?? (party === 'carrier' ? 'the carrier' : 'the client')} · mark done once checked`
          : `${ticked} of ${checks.length} checked · ${r.reason === 'changed' ? 'opened after a change' : `asked by ${r.requestedByName}`}`} />
    );
  };
  const showReadiness = order.status === 'quote' || order.status === 'booked';
  const saReadiness = readiness ? readinessOf(readiness, 'sa') : null;
  const railItems = [
    changeOrder && (
      <RailItem key="change" title="Change order" onOpen={() => setPanel('change')}
        icon={changeOrder.status === 'pending' ? FilePen : changeOrder.status === 'approved' ? CheckCircle2 : FilePen}
        tone={changeOrder.status === 'pending' ? 'amber' : changeOrder.status === 'approved' ? 'green' : 'gray'}
        sub={changeOrder.status === 'pending'
          ? `Waiting for dispatch · from ${changeOrder.requestedByName}`
          : `${CHANGE_ORDER_STATUS_LABEL[changeOrder.status]}${changeOrder.decidedByName ? ` by ${changeOrder.decidedByName}` : ''}`} />
    ),
    reviewItem(saReq, 'client', 'sa'),
    reviewItem(caReq, 'carrier', 'ca'),
    showReadiness && saReadiness && (
      <RailItem key="readiness" title="Paperwork checklist" onOpen={() => setPanel('readiness')}
        done={saReadiness.items.filter((i) => i.ok === true).length} total={saReadiness.items.length}
        sub={saReadiness.complete
          ? 'Everything the SA needs is filled in'
          : `${saReadiness.items.length - saReadiness.items.filter((i) => i.ok === true).length} left before the SA can go out`} />
    ),
  ].filter(Boolean);

  return (
    <LoadPhotosProvider value={photoStore}>
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1400px]">
      {/* The tray, the drop-anywhere frame and the saved/Undo card. */}
      <PhotoAdderLayer onOpenDocuments={() => setTab('documents')} />
      <Link href="/dashboard/orders" className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1 mb-4">
        ← Orders
      </Link>

      <OrderLoadCard
        order={order}
        thumb={
          /* The load's picture(s), with a "+" to add more — or, with none
             yet, an "Add picture" tile. See AddPictureTile. */
          <AddPictureTile onOpenPictures={() => setTab('pictures')}>
            {commodityFaces(order, linePhotos).length > 0 ? (
              /* Several commodities with pictures: one tile each, instead of
                 the one profile picture — see CommodityThumbs. */
              <CommodityThumbs faces={commodityFaces(order, linePhotos)}
                onOpen={(itemId, photoId) => setLineView({ itemId, photoId })}
                onMore={() => setTab('pictures')} />
            ) : order.coverThumbUrl ? (
              /* The load's profile picture, so it can be recognised before
                 its number is read. Opens the pictures. */
              <button type="button" onClick={() => setTab('pictures')} title="Load pictures"
                className="block rounded-xl hover:ring-2 hover:ring-brand-300 transition">
                <OrderCoverThumb url={order.coverThumbUrl} size={64} className="rounded-xl" alt="Load profile picture" />
              </button>
            ) : null}
          </AddPictureTile>
        }
        title={
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-1">
            <h1 className="text-[28px] leading-none font-bold text-gray-900 tracking-wide font-[family-name:var(--font-rajdhani)]">{orderDisplayNumber(order)}</h1>
            <StatusBadge status={order.status} />
            {order.recordImport && (
              <RecordImportBadge size="md" orderId={orderId}
                onChange={(on) => setOrder((prev) => (prev ? { ...prev, recordImport: on, recordImportChangedByName: user?.displayName ?? null } : prev))} />
            )}
            <DatTag summary={order.datPost} order={order} href="#dat" />
            {order.parentOrderId && (
              <Link href={`/dashboard/orders/${order.parentOrderId}`} className="text-xs text-gray-400 hover:text-brand-600">
                Suborder of {parentLabel(order.parentOrderId)}
              </Link>
            )}
          </div>
        }
        sub={
          <>
            <p className="text-sm text-gray-600">{order.clientName || order.shipperName} — {order.commodity}</p>
            {/* The same line as at the foot of Details, up here because it was
                only ever found by scrolling past every card (2026-11-11). */}
            <p className="text-xs text-gray-400 mt-0.5">
              Created {formatDate(order.createdAt as { toDate: () => Date } | null)} · Last updated {formatDate(order.updatedAt as { toDate: () => Date } | null)}
            </p>
            <OrderOwnersInline order={order} />
            {/* The load's other number, under the one it is known by. A BATS
                load leads with its BATS id and carries its TTMS number here; a
                TTMS load that predates the sequence carries the random number it
                used to have. See orderDisplayNumber(). */}
            {orderAltNumber(order) && (
              <p className="text-xs text-gray-400 mt-1 font-mono">
                {order.batsId ? 'TTMS ' : 'previously '}{orderAltNumber(order)}
              </p>
            )}
            {/* Where the label was, for admin and dispatch: an undo for a
                removal made by mistake. Nobody else is shown anything. */}
            {order.batsId && order.recordImport === false && (
              <p className="mt-1">
                <RecordImportRemoved orderId={orderId} byName={order.recordImportChangedByName}
                  onChange={(on) => setOrder((prev) => (prev ? { ...prev, recordImport: on } : prev))} />
              </p>
            )}
          </>
        }
        actions={
          <>
            {/* Beside the link button, not buried in a tab: the conversation
                about a load is part of the load's record, and the whole point of
                it living here is that nobody has to remember which room it was
                in. See DiscussButton. */}
            <DiscussButton recordId={orderId} />
            <CopyLinkButton />
            <Link data-es href={`/dashboard/orders/${orderId}/edit`}
              className="px-4 py-2 border border-gray-300 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50 transition">
              Edit
            </Link>
          </>
        }
      />

      {error && <div className="rounded-lg bg-red-50 border border-red-200 p-4 text-sm text-red-600 mt-4">{error}</div>}

      {/*
        Two columns on a wide screen: the load on the left, and on the right a
        rail of what needs doing — the next step, the reviews still open, and
        who owns the load. The rail stays in view while the left side scrolls.
        On a narrower screen the rail comes first, so the next step is never
        below the fold.
      */}
      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <aside className="space-y-4 xl:sticky xl:top-4 xl:col-start-2 xl:row-start-1 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto xl:pb-1">
          {step && (
            <section className="rounded-2xl border border-brand-100 bg-white p-5 shadow-sm">
              <p data-es className="text-[11px] font-semibold uppercase tracking-wider text-brand-600">Next step</p>
              {lead ? (
                <>
                  <h2 data-es className="mt-1 text-lg font-semibold text-gray-900">
                    {issues.length > 1 ? `Sort out ${issues.length} things first` : lead.title}
                  </h2>
                  <p className="mt-1 text-sm text-gray-600">
                    <Bi>{issues.length > 1
                      ? 'The load has drifted from its paperwork. Work through these, top first, before moving it on.'
                      : lead.text}</Bi>
                  </p>
                  {issues.length > 1 && (
                    <ol className="mt-3 space-y-1.5">
                      {issues.map((i) => {
                        const open = i.panel ? () => setPanel(i.panel!) : i.fix ? () => goFix(i.fix!) : undefined;
                        return (
                          <li key={i.key}>
                            <button type="button" onClick={open} disabled={!open}
                              className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-gray-50 disabled:cursor-default disabled:hover:bg-transparent">
                              <AlertTriangle className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${i.level === 'bad' ? 'text-red-600' : 'text-amber-600'}`} />
                              <span className="min-w-0">
                                <span data-es className="block text-sm font-medium text-gray-900">{i.title}</span>
                                <span className="block text-xs text-gray-500">{i.text}</span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                  {issues.length === 1 && (lead.panel || lead.fix) && (
                    <button type="button" data-es="Fix it"
                      onClick={() => (lead.panel ? setPanel(lead.panel) : goFix(lead.fix!))}
                      className="mt-3 text-sm font-semibold text-brand-600 hover:underline">
                      Fix it →
                    </button>
                  )}
                  <div className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-500">
                    <p data-es className="font-semibold text-gray-600">Then: {step.title}</p>
                    <p><Bi>{step.text}</Bi></p>
                  </div>
                </>
              ) : (
                <>
                  <h2 data-es className="mt-1 text-lg font-semibold text-gray-900">{step.title}</h2>
                  <p className="mt-1 text-sm text-gray-600"><Bi>{step.text}</Bi></p>
                </>
              )}

              {/* A quote's next step is a request to dispatch, not a status
                  change — see src/types/saRequest.ts. Every later rung keeps the
                  plain advance button. */}
              {order.status === 'quote' && (
                <div className="mt-4">
                  <RequestSaButton orderId={orderId}
                    owners={order.owners}
                    createdBy={order.createdBy}
                    onBrokerChanged={() => void refreshOwners()}
                    onRequested={() => {
                      setOrder((prev) => (prev ? { ...prev, status: 'booked' } : prev));
                      setSaRefresh((n) => n + 1);
                    }} />
                </div>
              )}
              {nextStatus && order.status !== 'cancelled' && order.status !== 'quote' && (
                <>
                  <button onClick={handleAdvance} disabled={advancing || advanceBlocked}
                    data-es={STATUS_LABEL[nextStatus]}
                    // Still pressable with issues open — nothing here is a
                    // guard, the routes are — but no longer the obvious thing
                    // to press while the card is listing what is wrong.
                    className={`mt-4 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${advanceBlocked
                      ? 'cursor-not-allowed border border-gray-200 bg-gray-50 text-gray-400'
                      : lead
                        ? 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-60'
                        : 'bg-brand-600 text-white shadow-sm hover:bg-brand-700 disabled:opacity-60'}`}>
                    {advancing ? 'Updating…' : `→ ${STATUS_LABEL[nextStatus]}`}
                  </button>
                  {blockedReason && (
                    <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-700">
                      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                      <span><Bi>{blockedReason}</Bi></span>
                    </p>
                  )}
                </>
              )}
            </section>
          )}

          {/* Who owns the load, on every tab — the first thing people look
              for. Above the open items since 2026-11-11, so it is on screen
              without scrolling the rail; the header line says it too. */}
          <div className="[&>#owners]:mb-0">
            <OrderOwnersCard order={order} onChanged={refreshOwners} />
          </div>

          <section>
            <p data-es className="mb-2 px-1 text-xs font-semibold text-gray-500">Open items</p>
            {railItems.length ? (
              <div className="space-y-2">{railItems}</div>
            ) : (
              <p data-es className="rounded-xl border border-dashed border-gray-200 px-3 py-3 text-xs text-gray-500">
                Nothing is waiting on anyone.
              </p>
            )}
          </section>

        </aside>

        <div className="min-w-0 xl:col-start-1 xl:row-start-1">
      {/* Tabs */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <div id="order-tabs" className="flex w-fit max-w-full gap-1 overflow-x-auto whitespace-nowrap rounded-xl border border-gray-200 bg-white p-1 tab-scroll scroll-mt-4 [&>*]:flex-shrink-0">
        {(['details', 'documents', 'pictures', 'suborders', 'history'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            data-es={t === 'suborders' ? 'Suborders' : t === 'pictures' ? 'Pictures' : t.charAt(0).toUpperCase() + t.slice(1)}
            className={`rounded-lg px-4 py-1.5 text-sm font-medium capitalize transition ${
              tab === t ? 'bg-brand-600 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
            }`}>
            {t === 'suborders' ? `Suborders (${suborders.length})`
              : t === 'documents' ? 'Documents'
              : t === 'pictures' ? <>
                  {`Pictures (${photoCount})`}
                  {/* The Dispatch Sheet review is waiting on a truck picture. */}
                  {truckMissing && (
                    <span title="A truck picture is needed for the Dispatch Sheet review"
                      className="ml-1.5 inline-block h-2 w-2 rounded-full bg-amber-500 align-middle" />
                  )}
                </>
              : t === 'history' ? 'History'
              : 'Details'}
          </button>
        ))}
      </div>
      {tab === 'details' && (
        <div className="flex items-center gap-1 text-xs font-medium">
          <button type="button" onClick={sectionFold.collapseAll}
            className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-gray-600 hover:bg-gray-100 hover:text-gray-900">
            <ChevronsDownUp className="h-3.5 w-3.5" /> <span data-es>Collapse all</span>
          </button>
          <button type="button" onClick={sectionFold.expandAll}
            className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-gray-600 hover:bg-gray-100 hover:text-gray-900">
            <ChevronsUpDown className="h-3.5 w-3.5" /> <span data-es>Expand all</span>
          </button>
        </div>
      )}
      </div>

      {/* Details tab */}
      {tab === 'details' && (
        <SectionCollapseContext.Provider value={sectionFold}>
        <div className="space-y-4">
          {/* General — pieces and weight live in Freight, per line */}
          <div id="general" className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 scroll-mt-4">
            <SectionHeading icon={ClipboardList} tone="brand" title="General" action={<SectionEditLink orderId={orderId} section="general" />}
              summary={<>
                {clientSnap && <><ClientTypeBadges snap={clientSnap} />{' '}</>}
                {[
                order.clientName || 'No client yet',
                partyById[order.clientId ?? '']?.phone ?? '',
                order.loadType ? LOAD_TYPE_LABEL[order.loadType] : '',
                order.sourceName ? `Source: ${order.sourceName}` : '',
              ].filter(Boolean).join(' | ')}
              </>} />
            {/* The dates moved to each stop in Route (2026-11-11): on a
                two-pickup load one Pickup Date here read as the whole trip's. */}
            <OrderClientInfo order={order} orderId={orderId} party={partyById[order.clientId ?? '']} snap={clientSnap}
              leadSource={String(leadSourceLabel(leadSources, order.sourceId, order.sourceName) ?? '')} />

          </div>

          {/* Freight */}
          <div id="freight" className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 scroll-mt-4">
            <SectionHeading icon={Package} tone="amber" title="Freight" action={<SectionEditLink orderId={orderId} section="freight" />}
              summary={(() => {
                const items = orderCommodityItems(order);
                const lbs = items.reduce((sum, i) => sum + (itemWeightLb(i) || 0), 0);
                const pieces = items.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
                const named = items.filter((i) => i.description);
                const list = named.slice(0, 3).map((i) => (Number(i.quantity) > 1 ? `${i.description} ×${i.quantity}` : i.description)).join(', ')
                  + (named.length > 3 ? ` +${named.length - 3} more` : '');
                const value = totalCommodityValue(items);
                const extras = accessorialLabels(order).length;
                return [
                  list,
                  pieces ? `${pieces} pc${pieces === 1 ? '' : 's'}` : '',
                  lbs ? `${Math.round(lbs).toLocaleString()} lbs` : '',
                  value ? `Value ${formatCurrency(value)}` : '',
                  order.transportType?.trim() ?? '',
                  extras ? `${extras} accessorial${extras === 1 ? '' : 's'}` : '',
                ].filter(Boolean).join(' | ') || 'Nothing entered yet';
              })()} />
            <div className="mb-4">
              <p data-es className="text-xs font-medium text-gray-500 mb-0.5">Transport type</p>
              {order.transportType?.trim()
                ? <p className="text-sm text-gray-900">{order.transportType}</p>
                : <p className="text-sm text-amber-700"><Bi>Not set — edit the freight to choose one before the paperwork goes out.</Bi></p>}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide border-b border-gray-200">
                    <th data-es className="pb-2 pr-4 font-medium">Commodity</th>
                    <th data-es className="pb-2 pr-4 font-medium">Pieces</th>
                    <th data-es className="pb-2 pr-4 font-medium">Dimensions (L × W × H)</th>
                    <th data-es className="pb-2 pr-4 font-medium">Weight</th>
                    <th data-es className="pb-2 font-medium text-right">Cargo value</th>
                  </tr>
                </thead>
                <tbody>
                  {orderCommodityItems(order).map((item) => (
                    <tr key={item.id} className="border-b border-gray-100 last:border-0">
                      <td className="py-2 pr-4 text-gray-900">
                        <LinePhotoCell order={order} item={item}
                          showPicture={orderCommodityItems(order).length > 1}
                          onOpen={(p) => setLineView({ itemId: item.id, photoId: p.id })}>
                        {item.description || '—'}
                        {/* The vehicle under its line rather than in columns of
                            its own: most loads have none, and five empty
                            columns would crowd out the ones every load uses. */}
                        {hasVehicleDetails(item) && (
                          <div className="mt-0.5 text-xs text-gray-500 space-y-0.5">
                            {vehicleSummary(item) && <div>{vehicleSummary(item)}</div>}
                            {item.vin && <div>VIN <span className="font-mono text-gray-700">{item.vin}</span></div>}
                          </div>
                        )}
                        {/* Where the line goes on and comes off — only on a
                            load with somewhere to choose between. */}
                        {(() => {
                          const route = itemRoute(order, item);
                          if (!route) return null;
                          return (
                            <div className="mt-1 text-xs space-y-0.5">
                              {([['Picked up at', route.pickupAt], ['Delivered to', route.deliverTo]] as const).map(([title, where]) => (
                                <div key={title} className="flex gap-1">
                                  <span data-es className="text-gray-500 flex-shrink-0">{title}</span>
                                  {where
                                    ? <span className="text-gray-700">{where}</span>
                                    : <Link href={`/dashboard/orders/${orderId}/edit?section=freight`} data-es
                                        className="text-amber-700 hover:underline">Not set — choose it</Link>}
                                </div>
                              ))}
                            </div>
                          );
                        })()}
                        </LinePhotoCell>
                      </td>
                      <td className="py-2 pr-4 text-gray-600">{item.quantity || '—'}</td>
                      <td className="py-2 pr-4 text-gray-600">{formatDimensions(item) || '—'}</td>
                      <td className="py-2 pr-4 text-gray-600">
                        {itemWeightLb(item) ? `${Math.round(itemWeightLb(item)).toLocaleString()} lbs` : '—'}
                      </td>
                      <td className="py-2 text-gray-600 text-right">
                        {item.value != null ? formatCurrency(item.value) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                {/* A total only means something across more than one line. */}
                {orderCommodityItems(order).length > 1 && (
                  <tfoot>
                    <tr className="border-t border-gray-200">
                      <td data-es colSpan={4} className="pt-2 pr-4 text-xs font-medium text-gray-500 uppercase tracking-wide">Total cargo value</td>
                      <td className="pt-2 text-gray-900 font-medium text-right">
                        {totalCommodityValue(orderCommodityItems(order)) != null
                          ? formatCurrency(totalCommodityValue(orderCommodityItems(order)) as number)
                          : '—'}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            <div id="freight-accessorials" className="mt-4 pt-4 border-t border-gray-100 scroll-mt-4">
              <p data-es className="text-xs font-medium text-gray-500 mb-1.5">Accessorials</p>
              {accessorialLabels(order).length ? (
                <div className="flex flex-wrap gap-1.5">
                  {accessorialLabels(order).map((l) => (
                    <span key={l} className="px-2 py-0.5 rounded-md bg-gray-100 text-xs text-gray-700">{l}</span>
                  ))}
                </div>
              ) : <p data-es className="text-sm text-gray-400">None</p>}
            </div>
          </div>

          {/* Loading and Unloading — its own card so it cannot be missed; see DockWorkCard. */}
          <DockWorkCard order={order} action={<SectionEditLink orderId={orderId} section="dock" />} />

          {/* Price and Terms */}
          <PriceAndTermsCard order={order} action={<SectionEditLink orderId={orderId} section="price" />} />

          {/* Route */}
          <div id="route" className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 scroll-mt-4">
            <SectionHeading icon={MapPin} tone="blue" title="Route"
              summary={(() => {
                const place = (a: { city?: string; state?: string } | null | undefined) =>
                  [a?.city, a?.state].filter(Boolean).join(', ') || '—';
                const extra = (order.extraPickups ?? []).length + (order.extraDeliveries ?? []).length;
                const when = (start: unknown, end: unknown) => {
                  const d = formatDateRange(start as Parameters<typeof formatDateRange>[0], end as Parameters<typeof formatDateRange>[0], '');
                  return d ? ` (${d})` : '';
                };
                return [
                  `${place(order.origin)}${when(order.pickupDate, order.pickupDateEnd)} → ${place(order.destination)}${when(order.deliveryDate, order.deliveryDateEnd)}`,
                  extra ? `${extra} more stop${extra === 1 ? '' : 's'}` : '',
                  order.laneMiles != null ? formatLaneMiles(order.laneMiles, order.laneMilesSource) : '',
                ].filter(Boolean).join(' | ');
              })()}
              action={
              <div className="flex items-center gap-3">
                <RouteViewSwitch />
                <SectionEditLink orderId={orderId} section="route" />
              </div>
            } />
            {/* Every stop down one line, in the order they are driven. */}
            <RouteStops order={order} orderId={orderId} partyById={partyById} />
            {/* Distance and the map link share one footer strip, so the
                stops above are not interrupted by them. */}
            <div className="mt-5 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3">
            {order.laneMiles !== null && order.laneMiles !== undefined ? (
              <div className="flex items-start gap-2.5">
                <Route className="mt-0.5 w-4 h-4 text-brand-600 shrink-0" />
                <div>
                  <p className="text-xs font-medium text-gray-500">{laneMilesLabel(order.laneMilesSource)}</p>
                  <p className="text-sm font-semibold text-gray-900">
                    {formatLaneMiles(order.laneMiles, order.laneMilesSource)}
                    <span className="font-normal text-gray-500"> · {laneMilesCaption(order.laneMilesSource)}</span>
                  </p>
                  {/* How old the number is. A stored mileage never moves on its
                      own, so this is the only thing on screen that says whether
                      it was worked out for this load last week or inherited
                      from a lane looked up a year ago. Absent on orders that
                      predate the field. */}
                  {milesAtNote ? <p className="text-xs text-gray-500">{milesAtNote}</p> : null}
                  {/* Whoever owns lane mileage — admins, and finance through
                      laneDistance.manage — and only on a Google figure: an
                      estimate is recomputed from scratch every time, so there
                      is nothing stale about it to refresh. Same test as the
                      route's guard, so the button never draws for a 403. */}
                  {(can('settings.manage') || can('laneDistance.manage')) && order.laneMilesSource === 'routes' ? (
                    <div className="mt-1 flex items-center gap-2">
                      <button
                        onClick={handleRefreshMiles}
                        disabled={refreshingMiles}
                        className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${refreshingMiles ? 'animate-spin' : ''}`} />
                        {refreshingMiles ? 'Checking…' : 'Recheck with Google'}
                      </button>
                      {milesNote ? <span className="text-xs text-gray-500">{milesNote}</span> : null}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : milesNeedLookup ? (
              <div className="flex items-start gap-2.5">
                <Route className="mt-0.5 w-4 h-4 text-brand-600 shrink-0" />
                <div>
                  <p data-es className="text-xs font-medium text-gray-500">Distance</p>
                  <button
                    onClick={handleLookUpMiles}
                    disabled={refreshingMiles}
                    className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshingMiles ? 'animate-spin' : ''}`} />
                    {refreshingMiles ? 'Asking Google…' : 'Work out the distance'}
                  </button>
                  <p className="text-xs text-gray-500">
                    {milesNote || (tripAddresses(order).length > 2
                      ? 'Part of this trip has not been looked up before, and each new leg is charged.'
                      : 'Nobody has looked this lane up before, and each new lane is charged.')}
                  </p>
                </div>
              </div>
            ) : (
              <p data-es className="text-sm text-gray-400">No distance yet</p>
            )}
            {/* Falls back to a link built on the fly, so orders saved before
                the field existed still get a usable route. */}
            {(() => {
              const mapUrl = order.routeMapUrl || buildTripMapUrl(tripAddresses(order));
              if (!mapUrl) return null;
              return (
                <a href={mapUrl} target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50">
                  <Map className="w-4 h-4 text-brand-600" />
                  View route in Google Maps
                  <ExternalLink className="w-3 h-3 text-gray-400" />
                </a>
              );
            })()}
            </div>
          </div>

          {/* Client Confirmation — the load confirmation, which the client
              signs before the carrier agreement may go out. Shown from the
              moment a load is booked rather than after a carrier is assigned:
              it is now the first signature of the two, so waiting for the
              carrier would be waiting on the thing it gates. */}
          {clientConfirmationStarted && (
            <div id="client-confirmation" className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 scroll-mt-4">
              {/* Who verified what before each SA went out — kept for good. */}
              <SectionHeading icon={FileSignature} tone="indigo" title="Client Confirmation" action={<SaVerificationRecord orderId={orderId} />}
                summary={order.shipperSignedAt || order.shipperSignerName
                  ? `Signed by ${order.shipperSignerName || 'the client'}${order.shipperSignedAt ? ` on ${formatDate(order.shipperSignedAt as { toDate: () => Date })}` : ''}`
                  : 'Not signed yet'} />
              {requestSaAgain && <div className="mb-3">{requestSaAgain}</div>}
              {order.shipperSignedAt || order.shipperSignerName ? (
                <div className="flex items-center gap-2 text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                  <span>✓</span>
                  <span>
                    Signed by <strong>{order.shipperSignerName || 'the client'}</strong>
                    {order.shipperSignedAt && (
                      <> on {formatDate(order.shipperSignedAt as { toDate: () => Date })}</>
                    )}
                    {order.shipperSignerIp && (
                      <span className="text-green-600 font-mono text-xs ml-1">({order.shipperSignerIp})</span>
                    )}
                    {order.shipperSignerDevice && (
                      <span className="text-green-600 text-xs ml-1">· {order.shipperSignerDevice}</span>
                    )}
                  </span>
                </div>
              ) : shipperAgreementSentTo ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                  <span>✉ Load confirmation sent to <strong>{shipperAgreementSentTo}</strong> — awaiting signature</span>
                  {can('orders.sendAgreement') && (
                    <button
                      onClick={resendShipperAgreement}
                      disabled={sendingShipperAgreement}
                      className="px-3 py-1 bg-white text-brand-700 border border-brand-200 text-xs font-semibold rounded-lg hover:bg-brand-50 disabled:opacity-50 transition"
                    >
                      {sendingShipperAgreement ? 'Sending…' : 'Resend'}
                    </button>
                  )}
                </div>
              ) : !can('orders.sendAgreement') ? (
                // Sending is admin and dispatch's, after their review. A
                // button that only ever answers "not allowed" is worse than
                // saying where it goes instead.
                <p className="text-sm text-gray-600">
                  {order.status === 'quote'
                    ? 'Once the client accepts the quote, use Request SA and dispatch will send it.'
                    : 'Dispatch sends this after reviewing the load. Its progress is shown above.'}
                </p>
              ) : (
                <div>
                  <button
                    onClick={() => void handleStartSaReview()}
                    disabled={startingSaReview}
                    data-es={saReq && (saReq.status === 'open' || saReq.status === 'sent') ? 'Open the SA review' : 'Send for Client Signature'}
                    className="px-3 py-1.5 bg-brand-50 text-brand-700 border border-brand-200 text-xs font-semibold rounded-lg hover:bg-brand-100 disabled:opacity-50 transition"
                  >
                    {startingSaReview ? 'Opening…'
                      : saReq && (saReq.status === 'open' || saReq.status === 'sent') ? 'Open the SA review'
                      : '✉ Send for Client Signature'}
                  </button>
                  <p className="mt-1 text-xs text-gray-500">
                    <Bi>Opens the review first. The SA is emailed from there once the load is checked, and the broker is told in this load&apos;s discussion.</Bi>
                  </p>
                </div>
              )}

              {/* The link, for sending another way. Its own fetch. Kept once
                  signed: it is where the client downloads their signed copy. */}
              <ClientSignLink
                orderId={orderId}
                orderNumber={orderDisplayNumber(order)}
                refreshKey={linkRefresh}
                onSent={(to) => setShipperAgreementSentTo((prev) => prev || to)}
                textTargets={partyTextTargets(partyById[order.clientId ?? ''])}
              />

              {/* A client who cannot sign on the link: staff upload what they
                  signed, mark the load Client Signed on it, and email the
                  client that it is registered. Gone once they e-sign. */}
              <div className="mt-3">
                <SignedSaUploads
                  order={order}
                  orderId={orderId}
                  eSigned={Boolean(order.shipperSignedAt)}
                  confirmation={order.paperSaConfirmedAt && order.paperSaConfirmedTo
                    ? { at: order.paperSaConfirmedAt, to: order.paperSaConfirmedTo, byName: order.paperSaConfirmedByName ?? '' }
                    : null}
                  canMarkSigned={handSignable && STATUS_NEXT[order.status] === 'shipper_signed'}
                  onMarkSigned={() => void handleAdvance()}
                  onChange={signedCopyChanged}
                />
              </div>

              {/* The signed SA as a PDF, and every version the load has had. */}
              <SaAgreementVersions orderId={orderId} signed={Boolean(order.shipperSignedAt)} refreshKey={linkRefresh} />

              {/* The waiver, once it has been used. Kept on the record and on
                  the screen even after the client signs late: it explains why
                  a rate confirmation went out when it did. */}
              {order.signatureWaivedAt && (
                <div className="mt-3 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2">
                  <p className="text-sm text-amber-800">
                    Dispatched without the client&rsquo;s signature
                    {order.signatureWaivedByName && <> by <strong>{order.signatureWaivedByName}</strong></>}
                    .
                  </p>
                  {order.signatureWaivedReason && (
                    <p className="text-xs text-amber-700 mt-1">{order.signatureWaivedReason}</p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Carrier */}
          <div id="carrier" className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 scroll-mt-4">
            <SectionHeading icon={Truck} tone="violet" title="Carrier"
              summary={[
                order.carrierName || 'No carrier yet',
                order.driverName ? `Driver: ${order.driverName}` : '',
                order.driverPhone || '',
                order.carrierPay ? `Pay ${formatCurrency(order.carrierPay)}` : '',
              ]
                .filter(Boolean).join(' | ')}
              action={!assigningCarrier && (
              <button onClick={openCarrierAssign}
                className="text-xs text-brand-600 hover:text-brand-700 font-medium">
                {order.carrierId ? 'Edit' : '+ Assign Carrier'}
              </button>
            )} />

            {addingCarrier && (
              <QuickAddCarrierModal
                onCreated={handleCarrierCreated}
                onCancel={() => setAddingCarrier(false)}
              />
            )}

            {assigningCarrier ? (
              <div className="space-y-3">
                <div>
                  <label data-es className="block text-xs font-medium text-gray-600 mb-1">Carrier</label>
                  {/* The button sits outside the dropdown because a trailing
                      option is invisible until you scroll a long carrier list —
                      the row inside the list is kept as a second way in, near
                      the top where it shows without scrolling. */}
                  <div className="flex gap-2">
                    <select value={selectedCarrierId} onChange={handleCarrierSelect}
                      className="flex-1 min-w-0 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400">
                      <option value="">— Unassigned —</option>
                      <option value={NEW_CARRIER}>+ Add a new carrier…</option>
                      {carriers.map((c) => (
                        <option key={c.id} value={c.id}>{c.companyName}</option>
                      ))}
                    </select>
                    <button type="button" onClick={() => setAddingCarrier(true)}
                      className="shrink-0 inline-flex items-center gap-1 px-3 py-2 border border-brand-200 bg-brand-50 text-brand-700 text-xs font-semibold rounded-lg hover:bg-brand-100 transition">
                      <Plus className="w-3.5 h-3.5" />
                      New Carrier
                    </button>
                  </div>
                </div>
                {selectedCarrierId && selectedCarrierId !== NEW_CARRIER && (
                  <div>
                    {/* Keyed so switching carriers in the dropdown re-reads the
                        one now selected rather than showing the last one's. */}
                    <CarrierCompliance key={selectedCarrierId} carrierId={selectedCarrierId} />
                    <p className="text-xs text-gray-500 mt-2">
                      <Bi>Saved to the carrier, not this load — the certificate as soon as it uploads, the
                      rest with its own button. Every load with this carrier shows the same.</Bi>
                    </p>
                  </div>
                )}
                <DriverPicker
                  carrierId={selectedCarrierId}
                  value={driverId}
                  onPick={handleDriverPick}
                  hint="Pick one of the carrier's drivers, or type a name below for a one-off."
                />
                <PersonNameFields label="Driver" value={driverName}
                  onChange={(v) => { setDriverName(v); setDriverId(null); }} />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label data-es className="block text-xs font-medium text-gray-600 mb-1">Driver Phone</label>
                    <input type="tel" value={driverPhone} onChange={(e) => setDriverPhone(e.target.value)} placeholder="(555) 555-5555"
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
                  </div>
                </div>
                <div>
                  <label data-es className="block text-xs font-medium text-gray-600 mb-1">Driver License</label>
                  <DriverLicenseUpload
                    orderId={orderId}
                    existingPath={driverLicensePath}
                    onUploaded={(path) => { setDriverLicensePath(path); setPrefillSource(''); }}
                  />
                </div>
                {prefillSource && (
                  <p className="text-xs text-gray-500">
                    Driver carried over from <strong className="font-medium">{prefillSource}</strong>,
                    the last load with this carrier. Change it if a different driver is running this one.
                  </p>
                )}
                <div className="flex gap-2 pt-1">
                  <button onClick={handleSaveCarrier} disabled={savingCarrier}
                    className="px-4 py-1.5 bg-brand-600 text-white text-xs font-semibold rounded-lg hover:bg-brand-700 disabled:opacity-50 transition">
                    {savingCarrier ? 'Saving…' : 'Save'}
                  </button>
                  <button onClick={() => setAssigningCarrier(false)}
                    className="px-4 py-1.5 border border-gray-300 text-gray-600 text-xs font-medium rounded-lg hover:bg-gray-50 transition">
                    Cancel
                  </button>
                </div>
              </div>
            ) : (() => {
              // Laid out (2026-11-11, chosen by the office from a set of
              // drafts): the carrier's name large with MC and DOT, four health
              // checks, FMCSA's full verdict, the contact / driver / insurance
              // boxes and what to fix — all in CarrierCompliance, which reads
              // the carrier record — then this load's Dispatch Sheet and its
              // driver link below. The name and driver belong to the load, so
              // they are handed in for it to place.
              const carrierCell = (
                <div>
                  <p data-es className="text-xs text-gray-500">Carrier</p>
                  {order.carrierId
                    ? <Link href={`/dashboard/carriers/${order.carrierId}?fromOrder=${encodeURIComponent(orderId)}`}
                        className="text-lg font-semibold text-brand-600 hover:underline">{order.carrierName}</Link>
                    : <p data-es className="text-sm text-gray-400">No carrier assigned yet</p>}
                </div>
              );
              const driverRow = (
                <div className="space-y-1.5 text-sm text-gray-900">
                  {order.driverName
                    ? <p className="font-semibold">{order.driverName}</p>
                    : <p data-es className="text-gray-400">No driver yet</p>}
                  {order.driverPhone && (
                    <p className="flex items-center gap-2">
                      <Phone className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                      <PhoneValue value={order.driverPhone} region={order.driverPhoneRegion} label="driver phone" />
                    </p>
                  )}
                  {/* A div, not a <p>: the upload field renders block elements a <p> cannot hold. */}
                  <div className="flex items-center gap-2">
                    <IdCard className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                    {order.driverLicenseStoragePath
                      ? <DriverLicenseUpload orderId={orderId} existingPath={order.driverLicenseStoragePath} onUploaded={() => {}} readOnly />
                      : <span data-es className="text-gray-400">No licence on file</span>}
                  </div>
                </div>
              );

              // The load's half of the health checks. The carrier's half
              // (FMCSA, insurance) is worked out inside CarrierCompliance.
              const lastStep = [...DRIVER_STEPS].reverse().find((s) => order.driverProgress?.[s]);
              const paperChecks: HealthCheck[] = [
                {
                  key: 'sheet', label: 'Dispatch Sheet', icon: FileSignature,
                  ...(order.carrierSignedAt ? { status: 'Signed', tone: 'green' as const }
                    : agreementSentTo ? { status: 'Sent, not signed', tone: 'blue' as const }
                    : !clientSignatureSatisfied(order) ? { status: 'Waiting on client', tone: 'amber' as const }
                    : { status: 'Not sent yet', tone: 'gray' as const }),
                },
                {
                  key: 'driver', label: 'Driver link', icon: Smartphone,
                  ...(lastStep ? { status: DRIVER_STEP_LABEL[lastStep], tone: 'green' as const }
                    : driverLinkState === 'opened' ? { status: 'Opened by driver', tone: 'green' as const }
                    : driverLinkState === 'sent' ? { status: 'Not opened yet', tone: 'blue' as const }
                    : driverLinkState === 'expired' ? { status: 'Expired', tone: 'amber' as const }
                    : driverLinkState === 'loading' ? { status: 'Loading…', tone: 'gray' as const }
                    : { status: 'Not made', tone: 'gray' as const }),
                },
              ];

              return order.carrierId ? (
                <CarrierCompliance key={order.carrierId} carrierId={order.carrierId} onCarrier={setCardCarrier}
                  nameCell={carrierCell} driverRow={driverRow} paperChecks={paperChecks} />
              ) : (
                <div className="space-y-4">
                  {carrierCell}
                  {(order.driverName || order.driverPhone) && <Tile icon={User} title="Driver">{driverRow}</Tile>}
                </div>
              );
            })()}

            {/* The Dispatch Sheet: where it stands, its link, its records and
                every copy. Also drawn on a BATS load with no carrier linked —
                the import linked none, and its signed dispatch sheet still
                needs a home. */}
            {!assigningCarrier && (order.carrierId || order.recordImport) && (
              <div className="mt-4 space-y-3 rounded-xl border border-gray-200 p-4">
                <PartHeading icon={FileSignature} title="Dispatch Sheet" aside={
                  order.carrierSignedAt ? <Pill tone="green">Signed</Pill>
                    : !order.carrierId ? null
                    : agreementSentTo ? <Pill tone="blue">Sent, not signed</Pill>
                    : !clientSignatureSatisfied(order) ? <Pill tone="amber">Waiting on client</Pill>
                    : <Pill tone="gray">Not sent yet</Pill>
                } />

                {order.carrierId && (order.carrierSignedAt ? (
                  <div className="flex items-start gap-2 text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      Signed by <strong>{order.carrierSignerName || 'carrier'}</strong>
                      {order.carrierSignedAt && (
                        <> on {formatDate(order.carrierSignedAt as { toDate: () => Date })}</>
                      )}
                      {order.carrierSignerIp && (
                        <span className="text-green-600 font-mono text-xs ml-1">({order.carrierSignerIp})</span>
                      )}
                      {order.carrierSignerDevice && (
                        <span className="text-green-600 text-xs ml-1">· {order.carrierSignerDevice}</span>
                      )}
                    </span>
                  </div>
                ) : agreementSentTo ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                    <span className="inline-flex items-center gap-2"><Mail className="h-4 w-4 shrink-0" />
                      <span>Sent to <strong>{agreementSentTo}</strong>, waiting for the signature</span></span>
                    {can('orders.sendAgreement') && (
                      <button
                        onClick={resendAgreement}
                        disabled={sendingAgreement}
                        className="px-3 py-1 bg-white text-brand-700 border border-brand-200 text-xs font-semibold rounded-lg hover:bg-brand-50 disabled:opacity-50 transition"
                      >
                        {sendingAgreement ? 'Sending…' : 'Resend'}
                      </button>
                    )}
                  </div>
                ) : !awaitingCarrierSignature ? null : clientSignatureSatisfied(order) ? (
                  <div>
                    {/* No direct send (2026-11-16): every first Rate Con goes
                        through the review, and the send route refuses one
                        without it. Dispatch opens the review; a broker asks
                        for it. */}
                    {caStatus === 'open' || caStatus === 'sent' ? (
                      can('orders.sendAgreement') ? (
                        <button
                          onClick={() => setPanel('ca')}
                          data-es="Open the Rate Con review"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-brand-600 text-white text-xs font-semibold rounded-lg hover:bg-brand-700 transition"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" /> Open the Rate Con review
                        </button>
                      ) : (
                        <p className="text-sm text-gray-600">
                          <Bi>Dispatch is reviewing the carrier and will send the Rate Con from the review.</Bi>
                        </p>
                      )
                    ) : can('orders.sendAgreement') ? (
                      <>
                        <button
                          onClick={() => void handleStartCaReview()}
                          disabled={startingCaReview}
                          data-es="Send for Carrier Signature"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-brand-600 text-white text-xs font-semibold rounded-lg hover:bg-brand-700 disabled:opacity-50 transition"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          {startingCaReview ? 'Opening…' : 'Send for Carrier Signature'}
                        </button>
                        <p className="mt-1 text-xs text-gray-500">
                          <Bi>Opens the Rate Con review first. The Rate Con is emailed from there once the carrier is checked.</Bi>
                        </p>
                      </>
                    ) : can('orders.create') && order.status !== 'completed' ? (
                      <RequestSaButton
                        party="carrier"
                        orderId={orderId}
                        carrierName={order.carrierName}
                        clientSigned
                        owners={order.owners}
                        createdBy={order.createdBy}
                        onBrokerChanged={() => void refreshOwners()}
                        onRequested={() => setCaRefresh((n) => n + 1)}
                      />
                    ) : null}
                    {order.signatureWaivedAt && !order.shipperSignedAt && (
                      <p className="text-xs text-amber-700 mt-2">
                        Going out without the client&rsquo;s signature
                        {order.signatureWaivedByName && <> — {order.signatureWaivedByName}</>}
                        {order.signatureWaivedReason && <> · {order.signatureWaivedReason}</>}
                      </p>
                    )}
                  </div>
                ) : (
                  /* The gate. The rate confirmation commits us to paying the
                     carrier, so it waits on the client agreeing to pay us. The
                     same test runs in the route — this is the explanation, not
                     the enforcement. */
                  <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2">
                    <p className="text-sm text-amber-800">
                      <Bi>The client has not signed the load confirmation yet. The dispatch sheet
                      cannot be sent until they do.</Bi>
                    </p>
                    {can('orders.waiveSignature') && !showWaive && (
                      <button
                        onClick={() => setShowWaive(true)}
                        className="mt-2 px-3 py-1.5 border border-amber-300 bg-white text-amber-800 text-xs font-semibold rounded-lg hover:bg-amber-100 transition"
                      >
                        Dispatch without a signature
                      </button>
                    )}
                    {can('orders.waiveSignature') && showWaive && (
                      <div className="mt-3 space-y-2">
                        <label className="block text-xs font-medium text-amber-900">
                          Why is this going out unsigned? <span className="font-normal">(optional)</span>
                        </label>
                        <input
                          type="text"
                          value={waiveReason}
                          onChange={(e) => setWaiveReason(e.target.value)}
                          maxLength={500}
                          placeholder="Client confirmed by phone, signing in the morning"
                          className="w-full border border-amber-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                        />
                        <p className="text-xs text-amber-700">
                          <Bi>This is recorded against the load with your name and posted in its chat
                          room. It is not a signature — the client can still be sent the load
                          confirmation and sign it afterwards.</Bi>
                        </p>
                        <div className="flex gap-2">
                          <button
                            onClick={handleWaiveSignature}
                            disabled={waiving}
                            className="px-3 py-1.5 bg-amber-600 text-white text-xs font-semibold rounded-lg hover:bg-amber-700 disabled:opacity-50 transition"
                          >
                            {waiving ? 'Recording…' : 'Dispatch without a signature'}
                          </button>
                          <button
                            onClick={() => { setShowWaive(false); setWaiveReason(''); }}
                            className="px-3 py-1.5 border border-amber-300 text-amber-800 text-xs font-medium rounded-lg hover:bg-amber-100 transition"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}

                {/* The Rate Con itself, straight under where it stands: the
                    newest copy as a card with Preview and PDF, earlier ones
                    folded. This is what people open the box for, so it comes
                    before the link and the records (2026-12-16). */}
                {order.carrierId && (
                  <SaAgreementVersions orderId={orderId} party="carrier" signed={Boolean(order.carrierSignedAt)} refreshKey={caRefresh} />
                )}

                {/* The carrier's link, to copy and send another way — the
                    same box as Client Confirmation's. Shows nothing until a
                    Carrier Agreement has gone to this carrier. */}
                {order.carrierId && (
                  <ClientSignLink
                    orderId={orderId}
                    orderNumber={orderDisplayNumber(order)}
                    party="carrier"
                    refreshKey={caRefresh}
                    onSent={(to) => setAgreementSentTo((prev) => prev || to)}
                    textTargets={carrierTextTargets(carriers.find((c) => c.id === order.carrierId))}
                  />
                )}

                {/* Asking for the carrier's review again. Not when the box
                    above is already offering the request (or dispatch's
                    review button) — one button, not two. */}
                {order.carrierId && !order.carrierSignedAt && can('orders.create') && caStatus !== 'open' && caStatus !== 'sent'
                  && !(awaitingCarrierSignature && clientSignatureSatisfied(order) && !agreementSentTo)
                  && order.status !== 'quote' && order.status !== 'cancelled' && order.status !== 'completed' && (
                  <div className="flex flex-wrap items-center gap-2">
                      <RequestSaButton
                        party="carrier"
                        orderId={orderId}
                        carrierName={order.carrierName}
                        clientSigned={clientSignatureSatisfied(order)}
                        owners={order.owners}
                        createdBy={order.createdBy}
                        onBrokerChanged={() => void refreshOwners()}
                        onRequested={() => setCaRefresh((n) => n + 1)}
                      />
                  </div>
                )}

                {/* A carrier who cannot sign on the link: upload what they
                    signed, mark the load Carrier Signed on it, and email them
                    that it is registered. Gone once they e-sign. */}
                <SignedSaUploads
                  order={order}
                  party="carrier"
                  orderId={orderId}
                  eSigned={Boolean(order.carrierSignedAt)}
                  confirmation={order.paperCaConfirmedAt && order.paperCaConfirmedTo
                    ? { at: order.paperCaConfirmedAt, to: order.paperCaConfirmedTo, byName: order.paperCaConfirmedByName ?? '' }
                    : null}
                  canMarkSigned={handCarrierSignable}
                  onMarkSigned={() => void handleAdvance()}
                  onChange={signedCopyChanged}
                />

                {/* The carrier's bill for the load. Same files as the Carrier
                    Invoice row on the Documents tab. */}
                <div className="border-t border-gray-100 pt-3">
                  <p data-es className="text-xs font-semibold text-gray-700 mb-1.5">Carrier invoice</p>
                  <OrderFileSlot orderId={orderId} kind="carrier_invoice" uploadLabel="Upload the carrier’s invoice" />
                </div>

                {/* The review's record and the vetting evidence — looked up
                    now and then, so at the foot rather than between the
                    status and the Rate Con. */}
                {order.carrierId && (
                  <div className="border-t border-gray-100 pt-3">
                    <p data-es className="text-xs font-semibold text-gray-700 mb-1.5">Records</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <SaVerificationRecord orderId={orderId} party="carrier" />
                      <CarrierVettingRecords orderId={orderId} />
                    </div>
                  </div>
                )}
              </div>
            )}

            {!assigningCarrier && order.carrierId && (
              <div className="mt-4">
                <DriverLinkCard orderId={orderId} progress={order.driverProgress} location={order.driverLocation}
                  onState={setDriverLinkState} />
              </div>
            )}

            {/* Asking dispatch to post the load on DAT, and keeping the post
                right until a truck is found — the old WhatsApp template.
                Draws nothing on a covered load that never had a post. */}
            {!assigningCarrier && (
              <DatPostCard orderId={orderId} orderEnded={order.status === 'cancelled' || order.status === 'completed'}
                onChanged={() => {
                  void getOrder(orderId).then((fresh) => { if (fresh.status === 'ok') setOrder(fresh.order); }).catch(() => {});
                }} />
            )}
          </div>

          {/* Payments — what Completed waits on. Shown once a carrier is booked. */}
          {['carrier_signed', 'in_transit', 'delivered', 'completed'].includes(order.status) && (
            <PaymentsCard orderId={orderId} order={order}
              onChanged={() => {
                void getOrder(orderId).then((fresh) => { if (fresh.status === 'ok') setOrder(fresh.order); }).catch(() => {});
              }} />
          )}

          {/* Shared-record approvals */}
          {(order.partyApprovals ?? []).length > 0 && (
            <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6">
              <SectionHeading icon={Users} tone="gray" title="Shared Record Approvals"
                summary={(order.partyApprovals ?? []).map((a) => `${a.partyName} (${a.role})`).join(' | ')} />
              <p className="text-xs text-gray-500 mb-3">
                <Bi>This order uses records belonging to another user. Each was authorized before use.</Bi>
              </p>
              <ul className="space-y-3">
                {(order.partyApprovals ?? []).map((a) => (
                  <li key={a.requestId} className="rounded-lg bg-gray-50 border border-gray-200 p-3">
                    <p className="text-sm text-gray-900">
                      <strong>{a.partyName}</strong>
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-gray-200 text-gray-700 text-xs font-medium">
                        as {a.role}
                      </span>
                    </p>
                    <p className="text-xs text-gray-600 mt-1">
                      Approved by <strong>{a.approvedByName}</strong>
                      {a.approvedByAdmin && ' (admin)'}
                      {a.approvedAt && <> on {formatDate(a.approvedAt as { toDate: () => Date })}</>}
                      {a.approvedByIp && (
                        <span className="text-gray-500 font-mono ml-1">({a.approvedByIp})</span>
                      )}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* BOL — drawn from Booked on, so the truck and the freight terms
              can be filled in before the second signature generates it. */}
          {order.status !== 'quote' && order.status !== 'cancelled' && (
            <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6">
              <SectionHeading icon={FileText} tone="teal" title="Bill of Lading"
                // The red list below is hidden while the card is folded, so the
                // folded line has to say it too — otherwise a load whose SA went
                // out with BOL fields blank reads as merely "not generated".
                summary={bolIsBlocked
                  ? <span className="font-semibold text-red-700">
                      {order.bolStoragePath ? 'Generated · ' : ''}
                      {/* The count apart from the words, so the Spanish bubble
                          can look the fixed part up. */}
                      {bolBlocked!.length}{' '}
                      <span>{bolBlocked!.length === 1 ? 'field missing for the BOL' : 'fields missing for the BOL'}</span>
                    </span>
                  : order.bolStoragePath ? 'Generated' : 'Not generated yet'}
                sub={order.bolStoragePath && !bolUrl ? <span data-es>Loading download link…</span> : undefined}
                action={
                <div className="flex gap-2">
                  {bolUrl && (
                    <button type="button" onClick={() => setShowBolPreview(true)}
                      className="px-3 py-1.5 border border-gray-300 text-gray-700 text-xs font-medium rounded-lg hover:bg-gray-50 transition">
                      Preview
                    </button>
                  )}
                  {bolUrl && (
                    <a data-es href={bolUrl} target="_blank" rel="noreferrer"
                      className="px-3 py-1.5 border border-gray-300 text-gray-700 text-xs font-medium rounded-lg hover:bg-gray-50 transition">
                      Download PDF
                    </a>
                  )}
                  {can('orders.bol') && (['carrier_signed', 'shipper_signed', 'in_transit', 'delivered', 'completed'] as const).includes(order.status as 'carrier_signed' | 'shipper_signed' | 'in_transit' | 'delivered' | 'completed') && (
                    <button onClick={() => handleGenerateBol()} disabled={generatingBol || bolIsBlocked}
                      title={bolIsBlocked ? 'Fill in the fields marked in red first' : undefined}
                      className="px-3 py-1.5 bg-brand-600 text-white text-xs font-semibold rounded-lg hover:bg-brand-700 disabled:opacity-50 disabled:cursor-not-allowed transition">
                      {generatingBol ? 'Generating…' : order.bolStoragePath ? 'Regenerate BOL' : 'Generate BOL'}
                    </button>
                  )}
                </div>
                } />
              {bolBlocked && (
                <BolMissingNotice missing={bolBlocked} onFix={fixBolField}
                  onFillAll={bolEditFields.length ? () => fixBolField({ kind: 'edit', section: 'general', field: bolEditFields[0] }) : undefined} />
              )}
              {bolIsOutdated && <BolOutdatedBanner canRegenerate={canRegenerateBol} />}
              {/* A BOL on file keeps the old values until somebody presses
                  Regenerate; the banner above is what tells them. */}
              <BolDetailsFields order={order} orderId={orderId} canEdit={can('orders.create')}
                onSaved={(patch) => setOrder({ ...order, ...patch })} />
              {/* Who it goes to once both sides have signed — see src/types/bolRequest.ts. */}
              {order.bolStoragePath && <BolSendPanel orderId={orderId} bolVersion={bolUrl ?? ''} />}
              {order.bolStoragePath && <BolVersions orderId={orderId} refreshKey={bolUrl} />}
            </div>
          )}

          {/* Always drawn, even empty, so a note can be added from here. One
              row per audience (2026-11-11), each saying who reads it — staff,
              the carrier or the client — since that is the thing to get
              right before typing. Empty rows fade back. */}
          <div id="notes" className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 scroll-mt-4">
            <SectionHeading icon={StickyNote} tone="gray" title="Notes and Instructions" action={<SectionEditLink orderId={orderId} section="notes" />}
              summary={(() => {
                // The start of each note, so a folded card still says what it holds.
                const clip = (t: string) => (t.length > 70 ? `${t.slice(0, 70).trimEnd()}…` : t);
                const flat = (t?: string | null) => clip(String(t ?? '').replace(/\s+/g, ' ').trim());
                const client = flat(order.clientInstructions) || flat(clientAddedInstructionsOf(order)[0]?.text);
                return [
                  order.notes ? `Internal: ${flat(order.notes)}` : '',
                  order.carrierInstructions ? `Carrier: ${flat(order.carrierInstructions)}` : '',
                  client ? `Client: ${client}` : '',
                ].filter(Boolean).join(' | ') || 'Empty';
              })()} />
            <div className="space-y-3">
              {([
                { key: 'internal', title: 'Internal notes', who: 'Staff only · never printed or sent', tone: 'gray' as const,
                  Icon: Lock, iconCls: 'bg-gray-100 text-gray-600', text: order.notes, empty: 'No notes.' },
                { key: 'carrier', title: 'For the carrier', who: 'Dispatch Sheet · BOL', tone: 'violet' as const,
                  Icon: Truck, iconCls: 'bg-violet-50 text-violet-600', text: order.carrierInstructions, empty: 'None.' },
                { key: 'client', title: 'For the client', who: 'Quote · Load confirmation', tone: 'indigo' as const,
                  Icon: UserRound, iconCls: 'bg-indigo-50 text-indigo-600', text: order.clientInstructions, empty: 'None.' },
              ]).map(({ key, title, who, tone, Icon, iconCls, text, empty }) => {
                const added = key === 'client' ? clientAddedInstructionsOf(order) : [];
                const filled = Boolean(text) || added.length > 0;
                return (
                  <div key={key} className={`flex gap-3 rounded-xl border px-4 py-3.5 ${
                    filled ? 'border-gray-200 bg-gray-50' : 'border-gray-200 opacity-60'}`}>
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${iconCls}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p data-es className="text-sm font-semibold text-gray-900">{title}</p>
                        <Pill tone={tone}>{who}</Pill>
                      </div>
                      {text
                        ? <p className="mt-1.5 text-sm text-gray-800 whitespace-pre-line">{text}</p>
                        : added.length === 0 && <p data-es className="mt-1.5 text-sm text-gray-400">{empty}</p>}
                      {/* The client's own, beside ours and never in place of them. */}
                      {added.map((e, i) => (
                        <div key={i} className="mt-2 rounded-lg border border-brand-100 bg-brand-50 px-3 py-2">
                          <p className="text-xs text-gray-500">
                            Added by the client · {e.signerName || 'signer'} when signing{e.version ? ` version ${e.version}` : ''}, {formatDateTime(e.at as unknown as { toDate: () => Date })}
                          </p>
                          <p className="text-sm text-gray-800 whitespace-pre-line mt-0.5">{e.text}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* This load's own terms, or the general ones. Only for those who
              keep the terms; the route checks again. A client-terms change can
              hold the SA, so the review panel re-reads. */}
          {(can('agreementTerms.manage') || can('settings.manage')) && (
            <OrderTermsCard orderId={orderId} onChanged={() => setSaRefresh((n) => n + 1)} />
          )}

          <div className="text-xs text-gray-400">
            Created {formatDate(order.createdAt as { toDate: () => Date } | null)} · Last updated {formatDate(order.updatedAt as { toDate: () => Date } | null)}
          </div>
        </div>
        </SectionCollapseContext.Provider>
      )}

      {/* The BOL on screen, from either tab. The signed link is stored with a
          PDF content type and no attachment disposition, so the browser's own
          viewer draws it in the frame. Download keeps the old new-tab link: a
          `download` attribute is ignored on a cross-origin URL. */}
      {showBolPreview && bolUrl && (
        <AgreementPdfPreview url={bolUrl} title="Bill of Lading"
          onClose={() => setShowBolPreview(false)}
          onDownload={() => window.open(bolUrl, '_blank', 'noreferrer')} />
      )}

      {/* Documents tab */}
      {tab === 'documents' && (
        <div className="space-y-6">
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-100">
            <thead className="bg-gray-50">
              <tr>
                {['Document', 'Status', 'Action'].map((h) => (
                  <th key={h} className="px-6 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {/* BOL. On a BATS load, the one sent from BATS can be uploaded
                  beside it — kept apart from TTMS's own slot, which Generate
                  overwrites (see `bol_copy` in src/types/orderFile.ts). */}
              <tr className="hover:bg-gray-50 transition align-top">
                <td className="px-6 py-4">
                  <p data-es className="text-sm font-medium text-gray-900">Bill of Lading</p>
                  <p className="text-xs text-gray-400">{order.recordImport ? 'Generated by TTMS, or the copy sent from BATS' : 'Auto-generated PDF'}</p>
                </td>
                <td className="px-6 py-4">
                  {order.bolStoragePath
                    ? <span data-es className="inline-flex items-center gap-1 text-xs text-green-700 bg-green-50 border border-green-200 rounded-full px-2 py-0.5 whitespace-nowrap"><Check className="w-3 h-3 shrink-0" />Available</span>
                    : order.recordImport && bolCopies > 0
                      ? <span data-es className="inline-flex items-center gap-1 text-xs text-green-700 bg-green-50 border border-green-200 rounded-full px-2 py-0.5 whitespace-nowrap"><Check className="w-3 h-3 shrink-0" />Copy uploaded</span>
                      : <span className="text-xs text-gray-400 whitespace-nowrap">{order.recordImport ? 'Not on file' : 'Not generated'}</span>}
                </td>
                <td className="px-6 py-4 space-y-2">
                  <div className="flex items-center gap-3">
                    {bolUrl && (
                      <button type="button" onClick={() => setShowBolPreview(true)}
                        className="text-xs text-brand-600 hover:underline">Preview</button>
                    )}
                    {bolUrl && (
                      <a data-es href={bolUrl} target="_blank" rel="noreferrer"
                        className="text-xs text-brand-600 hover:underline">Download</a>
                    )}
                    {(['carrier_signed', 'shipper_signed', 'in_transit', 'delivered', 'completed'] as const).includes(
                      order.status as 'carrier_signed' | 'shipper_signed' | 'in_transit' | 'delivered' | 'completed'
                    ) && can('orders.bol') && (
                      <button onClick={() => handleGenerateBol()} disabled={generatingBol || bolIsBlocked}
                        title={bolIsBlocked ? 'Fill in the fields marked in red first' : undefined}
                        className="text-xs text-brand-600 hover:text-brand-700 border border-brand-200 bg-brand-50 rounded-lg px-3 py-1.5 font-medium transition hover:bg-brand-100 disabled:opacity-50 disabled:cursor-not-allowed">
                        {generatingBol ? 'Generating…' : order.bolStoragePath ? 'Regenerate' : 'Generate BOL'}
                      </button>
                    )}
                  </div>
                  {bolBlocked && bolIsBlocked && can('orders.bol') && (
                    <BolMissingNotice missing={bolBlocked} onFix={fixBolField}
                      onFillAll={bolEditFields.length ? () => fixBolField({ kind: 'edit', section: 'general', field: bolEditFields[0] }) : undefined} />
                  )}
                  {bolIsOutdated && <BolOutdatedBanner canRegenerate={canRegenerateBol} />}
                  {order.recordImport && (
                    <OrderFileSlot orderId={orderId} kind="bol_copy" uploadLabel="Upload the BOL from BATS"
                      hint="The BOL as it was sent from BATS, PDF or picture." onCount={setBolCopies} />
                  )}
                </td>
              </tr>

              {/* Invoice to the client — the same arrangement as the BOL above. */}
              <tr className="hover:bg-gray-50 transition align-top">
                <td className="px-6 py-4">
                  <p data-es className="text-sm font-medium text-gray-900">Invoice</p>
                  <p className="text-xs text-gray-400">{order.recordImport ? 'Generated by TTMS, or the copy sent from BATS' : 'Auto-generated PDF'}</p>
                </td>
                <td className="px-6 py-4">
                  {invoicePath
                    ? <span data-es className="inline-flex items-center gap-1 text-xs text-green-700 bg-green-50 border border-green-200 rounded-full px-2 py-0.5 whitespace-nowrap"><Check className="w-3 h-3 shrink-0" />Available</span>
                    : order.recordImport && invoiceCopies > 0
                      ? <span data-es className="inline-flex items-center gap-1 text-xs text-green-700 bg-green-50 border border-green-200 rounded-full px-2 py-0.5 whitespace-nowrap"><Check className="w-3 h-3 shrink-0" />Copy uploaded</span>
                      : <span className="text-xs text-gray-400 whitespace-nowrap">{order.recordImport ? 'Not on file' : 'Not generated'}</span>}
                </td>
                <td className="px-6 py-4 space-y-2">
                  <div className="flex items-center gap-3">
                    {invoiceUrl && (
                      <a data-es href={invoiceUrl} target="_blank" rel="noreferrer"
                        className="text-xs text-brand-600 hover:underline">View Invoice</a>
                    )}
                    {/* Named `carrier_signed` rather than `shipper_signed`
                        since the two rungs swapped: the invoice waits for the
                        later of the two signatures, which is now the
                        carrier's. Listing the earlier one would offer an
                        invoice on a load no carrier has committed to. */}
                    {(['carrier_signed', 'in_transit', 'delivered', 'completed'] as const).includes(
                      order.status as 'carrier_signed' | 'in_transit' | 'delivered' | 'completed'
                    ) && (
                      <button onClick={handleGenerateInvoice} disabled={generatingInvoice}
                        className="text-xs text-brand-600 hover:text-brand-700 border border-brand-200 bg-brand-50 rounded-lg px-3 py-1.5 font-medium transition hover:bg-brand-100 disabled:opacity-50">
                        {generatingInvoice ? 'Generating…' : invoicePath ? 'Regenerate' : 'Generate Invoice'}
                      </button>
                    )}
                  </div>
                  {order.recordImport && (
                    <OrderFileSlot orderId={orderId} kind="client_invoice" uploadLabel="Upload the invoice from BATS"
                      hint="The invoice the client was sent from BATS, PDF or picture." onCount={setInvoiceCopies} />
                  )}
                </td>
              </tr>

              {/* The carrier's invoice to us — the same files as the slot in
                  the Carrier section. Shown on a BATS load too, whose import
                  linked no carrier, like the Signed Dispatch Sheet row. */}
              {(order.carrierId || order.recordImport) && (
                <tr className="hover:bg-gray-50 transition align-top">
                  <td className="px-6 py-4">
                    <p data-es className="text-sm font-medium text-gray-900">Carrier Invoice</p>
                    <p data-es className="text-xs text-gray-400">The carrier’s bill for this load</p>
                  </td>
                  <td className="px-6 py-4">
                    {carrierInvoices > 0
                      ? <span data-es className="inline-flex items-center gap-1 text-xs text-green-700 bg-green-50 border border-green-200 rounded-full px-2 py-0.5 whitespace-nowrap"><Check className="w-3 h-3 shrink-0" />Uploaded</span>
                      : <span data-es className="text-xs text-gray-400 whitespace-nowrap">Not uploaded</span>}
                  </td>
                  <td className="px-6 py-4">
                    <OrderFileSlot orderId={orderId} kind="carrier_invoice" uploadLabel="Upload the carrier’s invoice" onCount={setCarrierInvoices} />
                  </td>
                </tr>
              )}

              {/* POD */}
              <tr className="hover:bg-gray-50 transition">
                <td className="px-6 py-4">
                  <p data-es className="text-sm font-medium text-gray-900">Proof of Delivery</p>
                  <p data-es className="text-xs text-gray-400">PDF or image, max 20 MB</p>
                </td>
                <td className="px-6 py-4">
                  {podPath
                    ? <span data-es className="inline-flex items-center gap-1 text-xs text-green-700 bg-green-50 border border-green-200 rounded-full px-2 py-0.5 whitespace-nowrap"><Check className="w-3 h-3 shrink-0" />Uploaded</span>
                    : <span data-es className="text-xs text-gray-400 whitespace-nowrap">Not uploaded</span>}
                </td>
                <td className="px-6 py-4">
                  <DocumentUpload orderId={orderId} docType="pod" existingPath={podPath} onUploaded={handlePodUploaded} />
                </td>
              </tr>

              {/* Driver License */}
              <tr className="hover:bg-gray-50 transition">
                <td className="px-6 py-4">
                  <p data-es className="text-sm font-medium text-gray-900">Driver License</p>
                  <p data-es className="text-xs text-gray-400">Uploaded during carrier assignment</p>
                </td>
                <td className="px-6 py-4">
                  {order.driverLicenseStoragePath
                    ? <span data-es className="inline-flex items-center gap-1 text-xs text-green-700 bg-green-50 border border-green-200 rounded-full px-2 py-0.5 whitespace-nowrap"><Check className="w-3 h-3 shrink-0" />Uploaded</span>
                    : <span data-es className="text-xs text-gray-400 whitespace-nowrap">Not uploaded</span>}
                </td>
                <td className="px-6 py-4">
                  {order.driverLicenseStoragePath
                    ? <DownloadLink orderId={orderId} docType="license" label="View License" />
                    : <span className="text-xs text-gray-400">—</span>}
                </td>
              </tr>

              {/* The client's signed SA: the e-signed PDF when they signed on
                  the link, otherwise the copy staff uploaded — a scan, a PDF
                  or a photo of the page. A row of its own, beside the other
                  paperwork, rather than one of the other files. The same
                  slot as in Client Confirmation. */}
              <tr className="hover:bg-gray-50 transition align-top">
                <td className="px-6 py-4">
                  <p data-es className="text-sm font-medium text-gray-900">Signed Shipper Agreement (SA)</p>
                  <p className="text-xs text-gray-400">
                    {order.shipperSignedAt ? 'Signed on the link' : 'PDF or picture, when signed on paper or by email'}
                  </p>
                </td>
                <td className="px-6 py-4">
                  {order.shipperSignedAt ? (
                    <span className="inline-flex items-center gap-1 text-xs text-green-700 bg-green-50 border border-green-200 rounded-full px-2 py-0.5 whitespace-nowrap">
                      <Check className="w-3 h-3 shrink-0" />Signed {formatDate(order.shipperSignedAt as { toDate: () => Date })}
                    </span>
                  ) : order.clientSignatureRecord || saVerified ? (
                    <span data-es className="inline-flex items-center gap-1 text-xs text-green-700 bg-green-50 border border-green-200 rounded-full px-2 py-0.5 whitespace-nowrap"><Check className="w-3 h-3 shrink-0" />Verified</span>
                  ) : saUploads ? (
                    <span data-es className="inline-flex items-center gap-1 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5 whitespace-nowrap">Waiting for verification</span>
                  ) : (
                    <span data-es className="text-xs text-gray-400 whitespace-nowrap">Not uploaded</span>
                  )}
                </td>
                <td className="px-6 py-4 space-y-2">
                  {order.shipperSignedAt && (
                    <>
                      <p className="text-xs text-gray-500">
                        Signed electronically by <strong>{order.shipperSignerName || 'the client'}</strong>.
                      </p>
                      <SaAgreementVersions orderId={orderId} signed refreshKey={linkRefresh} />
                    </>
                  )}
                  <SignedSaUploads
                    order={order}
                    orderId={orderId}
                    eSigned={Boolean(order.shipperSignedAt)}
                    confirmation={order.paperSaConfirmedAt && order.paperSaConfirmedTo
                      ? { at: order.paperSaConfirmedAt, to: order.paperSaConfirmedTo, byName: order.paperSaConfirmedByName ?? '' }
                      : null}
                    canMarkSigned={handSignable && STATUS_NEXT[order.status] === 'shipper_signed'}
                    onMarkSigned={() => void handleAdvance()}
                    onChange={signedCopyChanged}
                    onCount={setSaUploads}
                    onVerifiedCount={setSaVerified}
                  />
                </td>
              </tr>

              {/* The carrier's signed agreement, the same way as the client's above —
                  on a BATS load too, whose import linked no carrier. */}
              {(order.carrierId || order.recordImport) && (
                <tr className="hover:bg-gray-50 transition align-top">
                  <td className="px-6 py-4">
                    <p data-es className="text-sm font-medium text-gray-900">Signed Dispatch Sheet</p>
                    <p className="text-xs text-gray-400">
                      {order.carrierSignedAt ? 'Signed on the link' : 'PDF or picture, when signed on paper or by email'}
                    </p>
                  </td>
                  <td className="px-6 py-4">
                    {order.carrierSignedAt ? (
                      <span className="inline-flex items-center gap-1 text-xs text-green-700 bg-green-50 border border-green-200 rounded-full px-2 py-0.5 whitespace-nowrap">
                        <Check className="w-3 h-3 shrink-0" />Signed {formatDate(order.carrierSignedAt as { toDate: () => Date })}
                      </span>
                    ) : order.carrierSignatureRecord || caVerified ? (
                      <span data-es className="inline-flex items-center gap-1 text-xs text-green-700 bg-green-50 border border-green-200 rounded-full px-2 py-0.5 whitespace-nowrap"><Check className="w-3 h-3 shrink-0" />Verified</span>
                    ) : caUploads ? (
                      <span data-es className="inline-flex items-center gap-1 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5 whitespace-nowrap">Waiting for verification</span>
                    ) : (
                      <span data-es className="text-xs text-gray-400 whitespace-nowrap">Not uploaded</span>
                    )}
                  </td>
                  <td className="px-6 py-4 space-y-2">
                    {order.carrierSignedAt && (
                      <>
                        <p className="text-xs text-gray-500">
                          Signed electronically by <strong>{order.carrierSignerName || 'the carrier'}</strong>.
                        </p>
                        <SaAgreementVersions orderId={orderId} party="carrier" signed refreshKey={caRefresh} />
                      </>
                    )}
                    <SignedSaUploads
                      order={order}
                      party="carrier"
                      orderId={orderId}
                      eSigned={Boolean(order.carrierSignedAt)}
                      confirmation={order.paperCaConfirmedAt && order.paperCaConfirmedTo
                        ? { at: order.paperCaConfirmedAt, to: order.paperCaConfirmedTo, byName: order.paperCaConfirmedByName ?? '' }
                        : null}
                      canMarkSigned={handCarrierSignable}
                      onMarkSigned={() => void handleAdvance()}
                      onChange={signedCopyChanged}
                      onCount={setCaUploads}
                      onVerifiedCount={setCaVerified}
                    />
                  </td>
                </tr>
              )}

              {/* The proof the carrier was vetted, and every Carrier
                  Selection File handed out — see src/types/carrierVetting.ts. */}
              {order.carrierId && <CarrierVettingDocumentsRow orderId={orderId} />}
            </tbody>
          </table>
        </div>
        <OrderFiles orderId={orderId} onChange={() => setFilesVersion((n) => n + 1)} />
        </div>
      )}

      {/* A freight line's pictures, opened from the picture beside it */}
      {lineView && (() => {
        const item = orderCommodityItems(order).find((it) => it.id === lineView.itemId);
        const list = item ? photosForItem(linePhotos, item) : [];
        const at = list.findIndex((p) => p.id === lineView.photoId);
        if (at < 0) return null;
        return (
          <PhotoLightbox
            photos={list}
            index={at}
            onIndex={(i) => setLineView({ itemId: lineView.itemId, photoId: list[i].id })}
            onClose={() => setLineView(null)}
            isCover={(p) => p.id === order.coverPhotoId}
            onSetCover={photoStore.setCover}
            onSave={async (p, patch) => {
              const saved = await updateLoadPhoto(order.id, p.id, patch);
              photoStore.replaced(saved);
              // Moved to another line or retyped: it is no longer in this set.
              if (!item || !photosForItem([saved], item).length) setLineView(null);
            }}
            canDelete={(p) => p.uploadedByUid === user?.uid || can('orders.viewAll')}
            onDelete={async (p) => {
              await photoStore.remove(p);
              const next = list.filter((x) => x.id !== p.id);
              setLineView(next.length ? { itemId: lineView.itemId, photoId: next[Math.min(at, next.length - 1)].id } : null);
            }}
            routeChoices={{ pickup: photoStore.pickupChoices, delivery: photoStore.deliveryChoices }}
            lines={photoStore.lines}
          />
        );
      })()}

      {/* Pictures tab */}
      {tab === 'pictures' && (
        <OrderPhotos truckNeeded={truckNeeded} />
      )}

      {/* History tab — read only when opened; see ChangeHistory. */}
      {tab === 'history' && (
        <ChangeHistory load={() => listOrderHistory(orderId)} refreshKey={order} startOpen />
      )}

      {/* Suborders tab */}
      {tab === 'suborders' && (
        <div>
          <div className="flex items-center justify-between mb-4">
            <p className="text-sm text-gray-600"><Bi>Split this order into separate loads with different carriers or dates.</Bi></p>
            <button onClick={handleCreateSuborder} disabled={splitting}
              className="px-4 py-2 bg-brand-600 text-white text-sm font-semibold rounded-lg hover:bg-brand-700 disabled:opacity-50 transition">
              {splitting ? 'Creating…' : '+ Create Suborder'}
            </button>
          </div>
          {suborders.length === 0 ? (
            <div className="bg-white rounded-xl border border-gray-200 p-10 text-center">
              <p data-es className="text-sm text-gray-400">No suborders yet.</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-100">
                <thead className="bg-gray-50">
                  <tr>
                    {['Order #', 'Status', 'Carrier', 'Pickup', 'Carrier Pay', ''].map((h) => (
                      <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {suborders.map((sub) => (
                    <tr key={sub.id} className="hover:bg-gray-50 transition">
                      <td className="px-4 py-3 text-sm font-mono font-medium text-brand-700">{orderDisplayNumber(sub)}</td>
                      <td className="px-4 py-3"><StatusBadge status={sub.status} /></td>
                      <td className="px-4 py-3 text-sm text-gray-600">{sub.carrierName || '—'}</td>
                      <td className="px-4 py-3 text-sm text-gray-600">{formatDate(sub.pickupDate as { toDate: () => Date } | null)}</td>
                      <td className="px-4 py-3 text-sm text-gray-800">{formatCurrency(sub.carrierPay)}</td>
                      <td className="px-4 py-3 text-right">
                        <Link data-es href={`/dashboard/orders/${sub.id}`} className="text-xs text-brand-600 hover:underline font-medium">View →</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
        </div>
      </div>

      {/*
        The reviews, each in a panel opened from its line in the rail. Always
        mounted so each can load itself and report back to the rail — see
        OrderSidePanel. A "Fix" link inside one closes the panel before taking
        the reader to the field.
      */}
      <OrderSidePanel open={panel === 'change'} onClose={closePanel} title="Change order" icon={FilePen}>
        {/* A broker's change to paperwork already sent, waiting for dispatch.
            Approving changes the whole load, so the page reads it again and
            both reviews refetch (each may have just reopened). */}
        <ChangeOrderPanel
          bare
          orderId={orderId}
          onLoaded={setChangeOrder}
          onDecided={() => {
            void getOrder(orderId).then((fresh) => { if (fresh.status === 'ok') setOrder(fresh.order); }).catch(() => {});
            setSaRefresh((n) => n + 1);
            setCaRefresh((n) => n + 1);
          }}
        />
      </OrderSidePanel>

      <OrderSidePanel open={panel === 'sa'} onClose={closePanel} title="Shipper Agreement (SA) review" icon={ShieldCheck}>
        <SaRequestPanel
          layout="panel"
          orderId={orderId}
          refreshKey={`${saRefresh}-${order.status}`}
          onLoaded={(r) => { setSaReq(r); setSaReqLoaded(true); }}
          askAgain={requestSaAgain}
          onStatusChange={(status) => setOrder((prev) => (prev ? { ...prev, status } : prev))}
          onSent={() => setLinkRefresh((n) => n + 1)}
          onFix={fixFromPanel}
          onSee={(t) => seeFromPanel('sa', t)}
          // Through toDate(): the order came over the API, so the timestamp is
          // a plain {_seconds} object with no .toDate() of its own.
          signed={order.shipperSignedAt && toDate(order.shipperSignedAt)
            ? { at: toDate(order.shipperSignedAt)!.getTime(), by: order.shipperSignerName || 'the client' }
            : null}
        />
      </OrderSidePanel>

      {/* After a "See" link: the way back to the review it came from. */}
      {seeFrom && !panel && (
        <div className="fixed bottom-5 right-5 z-30 flex items-center gap-1 rounded-full border border-gray-200 bg-white py-1 pl-1 pr-2 shadow-lg">
          <button type="button" onClick={() => setPanel(seeFrom)}
            className="inline-flex items-center gap-1.5 rounded-full bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span data-es>{seeFrom === 'sa' ? 'Back to the SA review' : 'Back to the Dispatch Sheet review'}</span>
          </button>
          <button type="button" onClick={() => setSeeFrom(null)} aria-label="Dismiss"
            className="rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* The carrier's review, the same shape as the SA's, once a broker asks. */}
      <OrderSidePanel open={panel === 'ca'} onClose={closePanel} title="Dispatch Sheet review" icon={ShieldCheck}>
        <SaRequestPanel
          layout="panel"
          party="carrier"
          orderId={orderId}
          refreshKey={`${caRefresh}-${order.carrierId ?? ''}`}
          onLoaded={(r) => { setCaStatus(r?.status ?? null); setCaReq(r); }}
          onSent={() => setCaRefresh((n) => n + 1)}
          onFix={fixFromPanel}
          onSee={(t) => seeFromPanel('ca', t)}
          signed={order.carrierSignedAt && toDate(order.carrierSignedAt)
            ? { at: toDate(order.carrierSignedAt)!.getTime(), by: order.carrierSignerName || 'the carrier' }
            : null}
        />
      </OrderSidePanel>

      {/* What the paperwork still needs, while there is still paperwork to
          come — a quote, or a load waiting on its SA. The quote PDF only while
          it is a quote: after that the client has the SA, and two documents
          with a price on them is one too many. */}
      {showReadiness && (
        <OrderSidePanel open={panel === 'readiness'} onClose={closePanel} title="Paperwork checklist" icon={ListChecks}>
          <OrderReadinessCard
            bare
            orderId={orderId}
            orderNumber={orderDisplayNumber(order)}
            showQuotePdf={order.status === 'quote'}
            refreshKey={order}
            onLoaded={setReadiness}
          />
        </OrderSidePanel>
      )}
    </div>
    </LoadPhotosProvider>
  );
}
