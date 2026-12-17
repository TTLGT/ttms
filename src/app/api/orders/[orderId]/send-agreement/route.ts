import { carrierPaymentDetails } from '@/types/loadConfirmation';
import { NextRequest, NextResponse } from 'next/server';
import { formatLongDateRange } from '@/lib/dateFormat';
import { adminDb, requirePermission, AdminAuthError } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { Resend } from 'resend';
import { agreementSentAlert, postOrderAlert } from '@/lib/chatAlerts';
import { actorForUid, recordEvent } from '@/lib/recordHistory';
import { signUrl } from '@/lib/appUrl';
import { brokerSnapshot, paperworkBroker } from '@/lib/orderOwnersServer';
import { termsForOrder } from '@/lib/agreementTermsServer';
import { carrierFingerprint } from '@/lib/carrierAgreements';
import { confirmationStops } from '@/lib/loadConfirmationServer';
import { takeCarrierVetting } from '@/lib/carrierVetting';
import { randomBytes } from 'crypto';
import { commodityPhotoId } from '@/lib/loadPhotosServer';
import {
  archiveRound, buildSaReview, freezeReview, requestRef, roundRef, saGateFactsFor, sendEntry,
} from '@/lib/saRequestsServer';
import { cleanCcList, outstandingChecks } from '@/types/saRequest';
import { arrangedServiceLabels, carrierAllInclusiveNote, carrierChargeLines, equipmentLabels, clientSignatureSatisfied, dimensionsSummary, dockEndProblem, dockWorkLines, orderCommodityItems, orderDeliveries, orderDisplayNumber, orderPickups, stopPlaces } from '@/types/order';
import type { Order } from '@/types/order';

type RouteContext = { params: Promise<{ orderId: string }> };

// The email, then the carrier vetting record, which asks FMCSA live and
// copies the SaferWeb page — up to a few seconds each on a slow day.
export const maxDuration = 60;

export async function POST(req: NextRequest, { params }: RouteContext) {
  let caller: { uid: string; email: string | undefined };
  try {
    caller = await requirePermission(req, 'orders.sendAgreement');
  } catch (e) {
    if (e instanceof AdminAuthError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    throw e;
  }

  if (!process.env.RESEND_API_KEY) {
    return NextResponse.json({ error: 'Email sending is not configured' }, { status: 503 });
  }
  const resend = new Resend(process.env.RESEND_API_KEY);
  const { orderId } = await params;

  const orderSnap = await adminDb.collection('orders').doc(orderId).get();
  if (!orderSnap.exists) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  }
  const order = orderSnap.data()!;

  if (!order.carrierId) {
    return NextResponse.json({ error: 'No carrier assigned to this order' }, { status: 400 });
  }

  /*
   * The client signs first.
   *
   * A rate confirmation is a commitment to pay a carrier for a load the client
   * has not yet agreed to pay us for, so it does not leave the building until
   * the load confirmation comes back signed — or until somebody holding
   * `orders.waiveSignature` has deliberately decided to dispatch without it.
   *
   * Checked here and not only on the screen: the button is the courtesy, this
   * is the rule. The route is reachable by anybody who can send agreements.
   */
  if (!clientSignatureSatisfied(order)) {
    return NextResponse.json(
      {
        error:
          'The client has not signed the load confirmation yet. Send it for signature first, ' +
          'or dispatch without a signature if you have that permission.',
        needsClientSignature: true,
      },
      { status: 409 },
    );
  }

  // A resend is for a carrier who has not signed yet. Once they have, a new
  // link would ask for a second signature on a load already confirmed — the
  // same refusal the SA route gives. Their signed copy is on the order.
  // A change to the load after they signed clears carrierSignedAt (see
  // planCarrierHold), which is what lets the updated sheet go out.
  if (order.carrierSignedAt) {
    return NextResponse.json({ error: 'The carrier has already signed this agreement.' }, { status: 409 });
  }

  /*
   * Who loads and unloads, and the conditions at each end, print on the
   * Dispatch Sheet and must be filled in before it goes (2026-11-09) — the
   * carrier is agreeing to them. The same test as the SA's send. Unlike the
   * SA there is no exemption for a resend: every carrier send is a new link
   * the carrier is asked to sign.
   */
  const dock = [dockEndProblem(order, 'pickup'), dockEndProblem(order, 'delivery')].filter(Boolean);
  if (dock.length) {
    return NextResponse.json({ error: `Fill in Loading and Unloading first: ${dock.join(' ')}` }, { status: 409 });
  }

  const carrierSnap = await adminDb.collection('carriers').doc(order.carrierId).get();
  if (!carrierSnap.exists) {
    return NextResponse.json({ error: 'Carrier not found' }, { status: 404 });
  }
  const carrier = carrierSnap.data()!;

  if (!carrier.email) {
    return NextResponse.json({ error: 'Carrier has no email address on file' }, { status: 400 });
  }

  /*
   * The carrier review comes before the send when a broker asked for it —
   * the same rule as the SA's (see src/lib/agreementRequestRoutes.ts). An
   * open Carrier Agreement request with unticked items is refused here, not
   * only greyed out.
   */
  const caSnap = await requestRef('carrier', orderId).get();
  const ca = caSnap.exists ? caSnap.data()! : null;
  if (ca?.status === 'open') {
    const left = outstandingChecks('carrier', ca.checks ?? {}, await saGateFactsFor(orderId, order, carrier));
    if (left.length > 0) {
      return NextResponse.json(
        { error: `Finish the carrier review first: ${left.map((c) => c.label.toLowerCase()).join(', ')}.` },
        { status: 409 },
      );
    }
  }
  // Who else the agreement is copied to — set by dispatch on the review.
  // Never the carrier's own address twice.
  const cc = cleanCcList(ca?.ccEmails).filter((e) => e !== String(carrier.email).trim().toLowerCase());

  /*
   * Each send of the carrier's agreement is its own link (unlike the
   * client's, which is revised in place), so each is numbered: the nth link
   * for this load is version n. One equality filter and the type in memory —
   * no composite index.
   */
  const earlier = (await adminDb.collection('signing_tokens').where('orderId', '==', orderId).get())
    .docs.filter((d) => d.data().type === 'carrier_agreement');
  const version = earlier.length + 1;
  /*
   * A resend switches off every earlier link the carrier has not signed.
   * Each send is a fresh link with the load as it stands now, so an older one
   * may quote a pay or a date that has since changed — and the sign route
   * would take a signature on it all the same. Only the newest can be signed.
   * A signed link is never touched: it is the legal record of what they
   * agreed to. See `replacedAt` in the sign route.
   */
  const stale = earlier.filter((d) => {
    const x = d.data();
    return !x.usedAt && !x.revokedAt && !x.replacedAt;
  });
  const kind: 'new' | 'resend' = earlier.length > 0 ? 'resend' : 'new';

  /*
   * A first link to this carrier goes out only from a review (2026-11-16),
   * the SA's rule since 2026-11-12. The Dispatch Sheet box used to email the
   * carrier from here with nothing checked; it now opens the review (or, for
   * a broker, Request Rate Con), and the send comes from that. A resend to
   * the same carrier is the link already reviewed. Counted per carrier, not
   * per load: links to a carrier who was swapped out do not make a first
   * send to the new one a "resend".
   */
  const sentToThisCarrier = earlier.some((d) => d.data().carrierId === order.carrierId);
  if (!sentToThisCarrier && ca?.status !== 'open' && ca?.status !== 'sent') {
    return NextResponse.json({
      error: 'Open the Rate Con review first (Request Rate Con), and send it from there once the carrier is checked.',
    }, { status: 409 });
  }
  const actor   = await actorForUid(caller.uid, caller.email).catch(() => null);
  // The broker on the load, named on the Dispatch Sheet and the email beside
  // the dispatcher who sent it — see paperworkBroker().
  const broker  = await paperworkBroker(order).catch(() => null);
  // Read before anything is written: a link naming terms nobody could read
  // would be worse than a send that fails and is tried again.
  const terms   = await termsForOrder(order, 'carrier');
  // The commodity picture this version's PDF shows, kept by id like the SA's
  // so the signed copy keeps it — see commodityPhotoId(). Best-effort: a send
  // never fails for want of a picture.
  const photoId = await commodityPhotoId(orderId, order.coverPhotoId).catch(() => null);

  const token      = randomBytes(32).toString('hex');
  const now        = Timestamp.now();
  const expiresAt  = Timestamp.fromDate(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));

  // Every pickup and every delivery, in order — a load with extra stops lists
  // them all rather than quoting only the first of each.
  const originStr      = stopPlaces(orderPickups(order)) || '—';
  const destinationStr = stopPlaces(orderDeliveries(order)) || '—';
  // A window when dispatch gave one — a carrier held to a single day it was
  // never promised is how a load gets refused at the dock.
  const pickupStr      = formatLongDateRange(order.pickupDate, order.pickupDateEnd);
  const deliveryStr    = formatLongDateRange(order.deliveryDate, order.deliveryDateEnd);
  const payStr         = order.carrierPay
    ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(order.carrierPay)
    : '—';

  const carrierPayment = carrierPaymentDetails(order);
  // The pay line by line, or the one total with a note naming the services it
  // covers — whichever the load chose (2026-12-11). Never both.
  const carrierCharges = carrierChargeLines(order as Partial<Order>);
  const payNote        = carrierAllInclusiveNote(order as Partial<Order>);
  const usdOf = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);
  const payTermsStr    = [carrierPayment.method, carrierPayment.fee].filter(Boolean).join(' · ');

  const batch = adminDb.batch();
  for (const d of stale) batch.update(d.ref, { replacedAt: now });
  batch.set(adminDb.collection('signing_tokens').doc(token), {
    orderId,
    carrierId:    order.carrierId,
    carrierEmail: carrier.email,
    type:         'carrier_agreement',
    createdAt:    now,
    expiresAt,
    usedAt:       null,
    signerName:   null,
    signerIp:     null,
    // What the carrier and client already have on file for this load — a
    // BATS-era order goes out under its BATS id. See orderDisplayNumber().
    orderNumber:  orderDisplayNumber(order),
    commodity:    order.commodity || '',
    weight:       order.weight    || 0,
    pieces:       order.pieces    || 0,
    // Snapshotted with the rest of the load: what the carrier signed against
    // must not shift if the order is edited afterwards.
    dimensions:   dimensionsSummary(orderCommodityItems(order as Partial<Order>)),
    // What the load moves on, under the key the client's link uses for it.
    // Absent on carrier links sent before 2026-10-21, which show none.
    equipment:    order.transportType || '',
    originStr,
    destinationStr,
    /*
     * Every stop with its facility, street, city/state/ZIP and window — the
     * same list the client's SA carries. "Dallas, TX" is a lane, not somewhere
     * a driver can be sent. Already part of carrierFingerprint()'s `stops`
     * hash, so adding it here holds no live sheet. Absent on sheets sent
     * before 2026-12-17, which still show the one-line lane.
     */
    stops:        confirmationStops(order),
    pickupDate:   order.pickupDate   || null,
    deliveryDate: order.deliveryDate || null,
    pickupDateEnd:   order.pickupDateEnd   || null,
    deliveryDateEnd: order.deliveryDateEnd || null,
    carrierPay:   order.carrierPay   || 0,
    // How and when the carrier is paid — carrierPaymentDetails(), never the
    // client's side. Absent on carrier links sent before 2026-12-07.
    payment:      carrierPayment,
    // Freight Transportation and each carrier-arranged service, adding up to
    // carrierPay — the carrier's own figures only. Absent, and the pay shown
    // as one figure, on sheets sent before 2026-12-11 and on any load that
    // does not break it down.
    ...(carrierCharges.length ? { charges: carrierCharges } : {}),
    // Under the total when it is not broken down and the carrier arranges a
    // service. Absent on sheets sent before 2026-12-11.
    ...(payNote ? { payNote } : {}),
    carrierName:  carrier.companyName,
    driverName:   order.driverName   || '',
    // The carrier's instructions. Never the order's notes, which are internal;
    // links sent before 2026-10-14 carry `notes` and still show it.
    specialInstructions: order.carrierInstructions || '',
    // Who loads, unloads and counts, as worded lines. Snapshotted like the
    // rest: a carrier who signed for a shipper-loaded trailer signed that.
    dockWork:     dockWorkLines(order as Partial<Order>),
    // Ramps, a winch, a liftgate… as labels, snapshotted with the rest. Paid
    // services under their own key, so the sheet does not read "Crane" as
    // something the truck must bring — see equipmentLabels().
    accessorials: equipmentLabels(order),
    // Every additional service by name with who arranges it — never a cost.
    services:     arrangedServiceLabels(order),
    /*
     * The terms as they stand now — this load's own, or the general ones —
     * copied in full, as the client's link does. A carrier signs what they
     * were sent, whatever the setting says by the time they open it. Links
     * sent before 2026-10-19 carry none and show DEFAULT_CARRIER_TERMS.
     */
    termsText:      terms.text,
    termsUpdatedAt: terms.updatedAt,
    termsFromOrder: terms.fromOrder,
    // What this sheet says, fingerprinted, so a later edit can be told from
    // a save that changed nothing it prints — see src/lib/carrierAgreements.ts.
    // Links sent before 2026-10-19 carry none and are compared another way.
    ...carrierFingerprint(order),
    version,
    cc,
    photoId,
    sentByName:   actor?.name ?? '',
    sentByEmail:  caller.email ?? '',
    ...brokerSnapshot(broker),
    lastSentAt:   now,
  });
  // Before the email, like the SA route: if the send then fails, pressing
  // Resend again makes another link and switches this one off too.
  await batch.commit();

  const link = signUrl(token);

  const sent = await resend.emails.send({
    from:    `TTL Dispatch <${process.env.RESEND_FROM_EMAIL ?? 'noreply@totaltransportlogistics.us'}>`,
    to:      carrier.email,
    ...(cc.length ? { cc } : {}),
    // The email says "reply to this email"; without this a reply went to the
    // no-reply sender and nobody read it.
    ...(broker?.email || caller.email ? { replyTo: broker?.email || caller.email } : {}),
    subject: `Rate Confirmation — ${orderDisplayNumber(order)}`,
    html:    buildEmailHtml({
      carrierName:      carrier.companyName,
      orderNumber:      orderDisplayNumber(order),
      originStr,
      destinationStr,
      commodity:        order.commodity || '—',
      transportType:    order.transportType || '',
      pickupStr,
      deliveryStr,
      formattedPay:     payStr,
      payLines:         carrierCharges.map((l) => ({ label: l.label, amount: usdOf(l.amount) })),
      payNote,
      payTerms:         payTermsStr,
      payParts:         carrierPayment.parts,
      signUrl: link,
      broker:  broker ?? { name: actor?.name ?? '', email: caller.email ?? '', phone: '' },
    }),
  });
  // Resend reports a refused send in the result rather than by throwing.
  // Said out loud, because everything below records that the email went out.
  if (sent.error) {
    return NextResponse.json({ error: `The email could not be sent: ${sent.error.message}` }, { status: 502 });
  }

  // Said in the room so that "has anybody sent the rate con yet" stops being
  // a question. Best-effort: the email has already left.
  // After the send, never before: an entry saying it went out must mean it
  // did. Best-effort for the same reason as the alert — the email has left,
  // and failing the request now would invite somebody to send it twice.
  await recordEvent(
    adminDb.collection('orders').doc(orderId),
    `Emailed the dispatch sheet ${kind === 'resend' ? 'again ' : ''}(version ${version}) to the carrier at ${carrier.email}`
      + `${cc.length ? `, copied to ${cc.join(', ')}` : ''}${stale.length ? '. Earlier unsigned links no longer work' : ''}`,
    actor ?? await actorForUid(caller.uid, caller.email),
  ).catch(() => {});

  const line = kind === 'resend'
    ? `The rate confirmation was emailed again to ${carrier.email} (version ${version}), with a new link.${stale.length ? ' Earlier links no longer work.' : ''}`
    : agreementSentAlert('carrier', carrier.email);
  // The link goes in the room as well as the email, as the client's does
  // (send-shipper-agreement): whoever is on the phone with the carrier can
  // read it out or text it. Everybody in the room is staff who can already
  // open the load, and a signature made from it records the device and
  // address it came from, so a colleague's could not pass for the carrier's.
  await postOrderAlert(orderId, `${line}${cc.length ? ` Copied to ${cc.join(', ')}.` : ''}${actor ? ` Sent by ${actor.name}.` : ''} E-signature link: ${link}`).catch(() => {});

  await recordCarrierSend().catch(() => {});

  /*
   * The carrier vetting record — the proof of what TTMS knew about the
   * carrier at the moment it was hired. See src/types/carrierVetting.ts.
   * After the email, never before: a send must not fail because FMCSA is
   * slow. But not silently either — a missing record is exactly the gap it
   * exists to close, so the room is told to save one by hand.
   */
  await takeCarrierVetting({
    orderId,
    order,
    actor: actor ?? await actorForUid(caller.uid, caller.email),
    trigger: 'dispatch_sheet',
    dispatchVersion: version,
  }).catch(() => postOrderAlert(orderId,
    'TTMS could not save the carrier vetting record for this Dispatch Sheet. Save one from Vetting records in the Carrier section.',
  ).catch(() => {}));

  /**
   * The send goes into the load's carrier verification record, the same way
   * the SA's does (see recordSend in send-shipper-agreement): which version,
   * to whom, by whom, and on the round's first send a frozen copy of what the
   * reviewer was looking at. A send with no review open is a round of its own.
   */
  async function recordCarrierSend() {
    const sentByName = actor?.name ?? caller.email ?? 'Dispatch';
    const send = sendEntry({ byName: sentByName, sentTo: carrier.email, cc, version, kind }, now);
    const frozen = await buildSaReview(orderId, order, false, 'carrier').then(freezeReview).catch(() => null);
    const reqRef = requestRef('carrier', orderId);
    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(reqRef);
      const d = snap.exists ? snap.data()! : null;
      if (d && (d.status === 'open' || d.status === 'sent' || d.status === 'done')) {
        const first = d.status === 'open';
        const patch: Record<string, unknown> = {
          ...(first ? {
            status: 'sent', sentAt: now, sentByName, sentTo: carrier.email, sentCc: cc,
            saVersion: version, dispatched: frozen,
          } : {}),
          sends: [...(Array.isArray(d.sends) ? d.sends : []), send],
        };
        tx.update(reqRef, patch);
        archiveRound(tx, 'carrier', orderId, { ...d, ...patch });
        return;
      }
      tx.set(roundRef('carrier', orderId, `direct-${now.toMillis()}`), {
        party: 'carrier',
        kind: 'direct',
        roundId: `direct-${now.toMillis()}`,
        orderId,
        orderNumber: orderDisplayNumber(order),
        clientName: String(order.clientName ?? ''),
        carrierName: String(carrier.companyName ?? ''),
        status: 'sent',
        note: '',
        requestedByName: sentByName,
        requestedAt: now,
        checks: {},
        sentAt: now, sentByName, sentTo: carrier.email, sentCc: cc,
        saVersion: version,
        dispatched: frozen,
        sends: [send],
        archivedAt: now,
      });
    });
  }

  return NextResponse.json({ success: true, sentTo: carrier.email, kind, version });
}

function buildEmailHtml(p: {
  carrierName: string;
  orderNumber: string;
  originStr: string;
  destinationStr: string;
  commodity: string;
  /** '' leaves the row out, on an older load that has none. */
  transportType: string;
  pickupStr: string;
  deliveryStr: string;
  formattedPay: string;
  /** The pay line by line, when the load breaks it down — carrierChargeLines(). */
  payLines: { label: string; amount: string }[];
  /** The all-inclusive line under the total, or ''. */
  payNote: string;
  /** Carrier Pay Terms and any fee the carrier pays, or ''. */
  payTerms: string;
  /** On a complex load, the payments that touch the carrier. */
  payParts: { label: string; amount: string; terms?: string; fee?: string }[];
  signUrl: string;
  /** Who the carrier should call about the load — see paperworkBroker(). */
  broker: { name: string; email: string; phone: string };
}) {
  const row = (label: string, value: string, bg = '#ffffff') =>
    `<tr style="background:${bg}">
      <td style="padding:10px 16px;font-size:12px;color:#6b7280;text-transform:uppercase;letter-spacing:1px;width:120px">${label}</td>
      <td style="padding:10px 16px;font-size:14px;color:#111827;font-weight:500">${value}</td>
    </tr>`;

  // Payment method names are free text an admin typed in Settings.
  const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // Escaped, unlike the load's own values above: a name is free text typed
  // into a profile, and this is the one row built from it.
  const brokerContact = [p.broker.name, p.broker.phone, p.broker.email]
    .map((x) => x.trim()).filter(Boolean)
    .map((x) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'))
    .join(' &middot; ');

  return `<!DOCTYPE html>
<html>
<body style="font-family:Arial,sans-serif;background:#f3f4f6;margin:0;padding:20px">
  <div style="max-width:600px;margin:0 auto;background:#fff;border-radius:10px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,.08)">
    <div style="background:#1e3a5f;color:#fff;padding:24px 32px">
      <p style="margin:0;font-size:11px;font-weight:bold;letter-spacing:2px;color:#93c5fd;text-transform:uppercase">Total Transport Logistics</p>
      <h1 style="margin:4px 0 0;font-size:22px;font-weight:bold">Rate Confirmation</h1>
    </div>
    <div style="padding:32px">
      <p style="color:#374151;font-size:15px;margin-top:0">Hello <strong>${p.carrierName}</strong>,</p>
      <p style="color:#374151;font-size:15px">Please review and sign the rate confirmation for load <strong>${p.orderNumber}</strong>.</p>
      <table style="width:100%;border-collapse:collapse;margin:24px 0;border:1px solid #e5e7eb;border-radius:6px;overflow:hidden">
        ${row('From',      p.originStr,      '#f9fafb')}
        ${row('To',        p.destinationStr, '#ffffff')}
        ${row('Commodity', p.commodity,      '#f9fafb')}
        ${p.transportType ? row('Transport type', p.transportType.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), '#f9fafb') : ''}
        ${row('Pickup',    p.pickupStr,      '#ffffff')}
        ${row('Delivery',  p.deliveryStr,    '#f9fafb')}
        <tr style="background:#fff">
          <td style="padding:10px 16px;font-size:12px;color:#6b7280;text-transform:uppercase;letter-spacing:1px">Carrier Pay</td>
          <td style="padding:10px 16px;font-size:18px;color:#111827;font-weight:700">${p.formattedPay}</td>
        </tr>
        ${p.payLines.map((l) => row(esc(l.label), esc(l.amount), '#f9fafb')).join('')}
        ${p.payNote ? `<tr style="background:#fff"><td colspan="2" style="padding:0 16px 10px;font-size:12px;color:#6b7280">${esc(p.payNote)}</td></tr>` : ''}
        ${p.payTerms ? row('Payment', esc(p.payTerms), '#f9fafb') : ''}
        ${p.payParts.map((part) => row(esc(part.label),
          `${esc(part.amount)}${[part.terms, part.fee].filter(Boolean).map((x) => `<br><span style="font-size:12px;color:#6b7280">${esc(x!)}</span>`).join('')}`,
          '#f9fafb')).join('')}
        ${brokerContact ? row('Broker', brokerContact, '#f9fafb') : ''}
      </table>
      <div style="text-align:center;margin:32px 0">
        <a href="${p.signUrl}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:14px 48px;border-radius:8px;font-size:16px;font-weight:bold">
          Review &amp; Sign →
        </a>
      </div>
      <p style="color:#9ca3af;font-size:12px;text-align:center;margin-bottom:0">When you open it, you will be asked for your email address or phone number &mdash; the address this email came to works. This link expires in 7 days. If you have any questions, reply to this email or contact your broker.</p>
    </div>
    <div style="border-top:1px solid #e5e7eb;padding:16px 32px;background:#f9fafb">
      <p style="margin:0;font-size:11px;color:#9ca3af;text-align:center">Total Transport Logistics · totaltransportlogistics.us</p>
    </div>
  </div>
</body>
</html>`;
}
