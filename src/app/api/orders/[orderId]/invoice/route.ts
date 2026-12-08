import { addedFeeLines } from '@/types/clientFees';
import { CLIENT_PART_IN_SENTENCE } from '@/types/loadConfirmation';
import { NextRequest, NextResponse } from 'next/server';
import { formatLongDateRange } from '@/lib/dateFormat';
import { adminDb, adminStorage, requirePermission, AdminAuthError } from '@/lib/firebase-admin';
import { documentAlert, postOrderAlert } from '@/lib/chatAlerts';
import { actorForUid, updateWithHistory } from '@/lib/recordHistory';
import { generateInvoiceBuffer } from '@/lib/invoice-pdf';
import type { InvoiceData } from '@/lib/invoice-pdf';
import { clientChargeLines, orderDeliveries, orderDisplayNumber, orderPickups, stopPlaces } from '@/types/order';

type RouteContext = { params: Promise<{ orderId: string }> };

const fmtDate = (ts: { toDate?: () => Date } | null | undefined): string => {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  return ts.toDate().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
};

/**
 * Handed straight back to whoever asked for the generation. Reading an
 * *existing* invoice goes through /api/orders/{id}/document instead, which
 * checks order ownership — this route is finance-and-admin only.
 */
async function getSignedUrl(filePath: string): Promise<string> {
  const [url] = await adminStorage.bucket().file(filePath).getSignedUrl({
    action: 'read',
    expires: Date.now() + 2 * 60 * 60 * 1000,
  });
  return url;
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  let caller: { uid: string; email: string | undefined };
  try {
    caller = await requirePermission(req, 'orders.invoice');
  } catch (e) {
    if (e instanceof AdminAuthError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    throw e;
  }

  const { orderId } = await params;

  const orderSnap = await adminDb.collection('orders').doc(orderId).get();
  if (!orderSnap.exists) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  const order = orderSnap.data()!;

  const data: InvoiceData = {
    // The number the load is known by, which for a BATS-era order is its BATS
    // id — see orderDisplayNumber(). A document must carry what the carrier
    // and the client already have on file for this load.
    invoiceNumber:     orderDisplayNumber(order),
    invoiceDate:       new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
    clientName:       order.clientName    ?? '',
    consigneeName:    order.consigneeName ?? '',
    shipperName:       order.shipperName          ?? '',
    commodity:         order.commodity            ?? '',
    pieces:            order.pieces               ?? 0,
    weight:            order.weight               ?? 0,
    // Every stop, so a multi-stop load is billed against the route it ran.
    pickupPlaces:      stopPlaces(orderPickups(order)),
    deliveryPlaces:    stopPlaces(orderDeliveries(order)),
    pickupDate:        formatLongDateRange(order.pickupDate, order.pickupDateEnd),
    deliveryDate:      formatLongDateRange(order.deliveryDate, order.deliveryDateEnd),
    agreedRate:        order.agreedRate           ?? 0,
    // The same lines the client's SA prints — see clientChargeLines().
    charges:           clientChargeLines(order),
    // Fees the client pays on top of the rate, named for what causes them.
    // Before 2026-12-07 the invoice charged none, though the SA showed them.
    fees:              addedFeeLines(order, (leg) => CLIENT_PART_IN_SENTENCE[leg] ?? 'a payment'),
    shipperSignerName: order.shipperSignerName    ?? null,
    shipperSignedAt:   order.shipperSignedAt ? fmtDate(order.shipperSignedAt) : null,
    shipperSignerIp:   order.shipperSignerIp      ?? null,
    generatedAt:       new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
  };

  const buffer   = await generateInvoiceBuffer(data);
  const filePath = `invoices/${orderId}.pdf`;

  await adminStorage.bucket().file(filePath).save(buffer, {
    metadata: { contentType: 'application/pdf' },
  });

  await updateWithHistory(adminDb.collection('orders').doc(orderId), {
    invoiceStoragePath: filePath,
    updatedAt:          new Date(),
  }, await actorForUid(caller.uid, caller.email), order.invoiceStoragePath ? 'Generated the invoice again' : 'Generated the invoice');

  // Best-effort, like the BOL: the invoice is generated either way.
  await postOrderAlert(orderId, documentAlert('Invoice', true)).catch(() => {});

  const url = await getSignedUrl(filePath);
  return NextResponse.json({ url, path: filePath });
}
