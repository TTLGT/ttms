'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { orderViewLabel, toOrderView, viewIsSorted } from '@/types/orderView';
import { listOrdersPage, countOrdersByStatus } from '@/lib/orders';
import type { Order, OrderStatus } from '@/types/order';
import StatusBadge from '@/components/orders/StatusBadge';
import RecordImportBadge from '@/components/orders/RecordImportBadge';
import DatTag from '@/components/orders/DatTag';
import OrderLink from '@/components/orders/OrderLink';
import { OrderCoverThumb } from '@/components/photos/PhotoBits';
import ResizableTh from '@/components/table/ResizableTh';
import { useColumnWidths, type ColumnWidths } from '@/lib/useColumnWidths';
import { personHref } from '@/lib/directoryProfile';
import { useDateFormatters } from '@/lib/useDateFormatters';
import ExtraStopsNote from '@/components/orders/ExtraStopsNote';
import { Bi, Es } from '@/components/spanish/Es';

const FILTER_TABS: { label: string; value: OrderStatus | 'all' }[] = [
  { label: 'All',            value: 'all' },
  { label: 'Quote',          value: 'quote' },
  { label: 'Booked',         value: 'booked' },
  { label: 'Client Signed',  value: 'shipper_signed' },
  { label: 'In Transit',     value: 'in_transit' },
  { label: 'Delivered',      value: 'delivered' },
  { label: 'Completed',      value: 'completed' },
];

/**
 * Column order, labels and starting widths in one place.
 *
 * The keys are persisted in the user's browser, so renaming one silently
 * discards everyone's saved width for that column — change a key only when you
 * mean to reset it.
 */
const COLUMNS: { key: string; label: string; align?: 'left' | 'right'; width: number }[] = [
  // Wide enough for a TTL number beside a load's profile picture.
  { key: 'orderNumber', label: 'Order #',   width: 165 },
  { key: 'client',      label: 'Client',    width: 150 },
  { key: 'owner',       label: 'Owner',     width: 150 },
  { key: 'shipper',     label: 'Shipper',   width: 165 },
  { key: 'route',       label: 'Route',     width: 230 },
  { key: 'commodity',   label: 'Commodity', width: 300 },
  { key: 'status',      label: 'Status',    width: 145 },
  { key: 'pickup',      label: 'Pickup',    width: 120 },
  { key: 'rate',        label: 'Rate',      width: 105 },
  { key: 'actions',     label: '',          width: 90, align: 'right' },
];

// Module-level so the hook's load effect has a stable dependency.
const DEFAULT_WIDTHS: ColumnWidths = Object.fromEntries(COLUMNS.map((c) => [c.key, c.width]));

const WIDTH_STORAGE_KEY = 'ttms.columnWidths.orders';

/**
 * Rows per request.
 *
 * The list used to fetch the entire collection — ten thousand orders, twelve
 * megabytes and seventeen seconds before a single row appeared, then ninety
 * thousand table cells for the browser to lay out. Fifty comfortably overfills
 * a screen, and the next fifty arrive in about a quarter of a second.
 */
const PAGE_SIZE = 50;

function formatCurrency(n: number): string {
  if (!n) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);
}

/**
 * Who owns a load, for the Owner column — names worked out by the server
 * (`order.owners`). A BATS name with no account behind it is still worth
 * showing; an order owned by nobody is open only to admin, dispatch and
 * finance, which is what "Nobody" tells them.
 */
function ownerLabel(order: Order): string {
  const o = order.owners;
  if (!o) return '—';
  const names = [...o.people.map((p) => p.name), ...o.groups.map((g) => g.name), ...o.pending];
  if (names.length) return names.join(', ');
  return o.batsName || 'Nobody';
}

/** Guards the tab read out of the URL — anything else falls back to All. */
function isStatus(value: string | null): value is OrderStatus {
  return !!value && FILTER_TABS.some((t) => t.value === value && t.value !== 'all');
}

function OrdersList() {
  // Dates are written the way the company setting says — see Settings →
  // Operations → Date Format.
  const { formatDate } = useDateFormatters();
  const [orders, setOrders]   = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [cursor, setCursor]   = useState<string | null>(null);
  const [error, setError]     = useState('');
  const [counts, setCounts]   = useState<Record<string, number> | null>(null);

  /*
    The search text and the status tab live in the URL, not in component state.

    That is what makes a result openable and returnable-from: a broker searches
    for a customer, opens the third load, decides it is the wrong one and hits
    Back — and lands on the same search, not an empty box and page one. It also
    makes the list linkable, so "the Laredo quotes" can be pasted into chat.

    Written with `replace` rather than `push`, so typing does not leave a
    history entry per letter. Back still returns here from an order, because
    opening the order was itself a push.
  */
  const router       = useRouter();
  const pathname     = usePathname();
  const searchParams = useSearchParams();

  const applied = (searchParams.get('q') ?? '').trim();
  /*
    Set when the list was opened from somebody's book of business on their
    directory page. An email rather than a uid: that is what the directory
    links on, it is the only identifier a colleague who has never signed in
    has, and it keeps a pasted link readable. The server resolves it — see
    lib/ownerFilter.ts.

    No permission of its own. The filter narrows what this reader can already
    see, so every row it shows is one the unfiltered list would have shown, and
    who owns a load is already on the load's own page.
  */
  const owner = (searchParams.get('owner') ?? '').trim();
  /*
    Set when the list was opened by clicking a card on the dashboard. It is a
    named slice of the book — "unsigned agreements", "documents missing" —
    defined once in lib/orderViews.ts and counted there for the card, so the
    list shows exactly the loads the number promised.

    A view is not paged: two of them are an OR served by two queries, and
    sorting the rest in Firestore would want an index per view. The server
    returns up to two hundred, newest first, and says so below.
  */
  const viewParam = searchParams.get('view');
  const view = toOrderView(viewParam);
  const filter: OrderStatus | 'all' = isStatus(searchParams.get('status'))
    ? (searchParams.get('status') as OrderStatus)
    : 'all';

  const setParam = useCallback((key: string, value: string, fallback: string) => {
    const params = new URLSearchParams(searchParams.toString());
    // The default is left out entirely, so a bare /dashboard/orders keeps
    // meaning exactly what it means today.
    if (value === fallback) params.delete(key);
    else params.set(key, value);
    // Anything else the reader chooses replaces the view rather than narrowing
    // it. A view already fixes a status set of its own, and the server answers
    // it as one bounded query — "unsigned agreements, but only the booked
    // ones" would be a filter the list cannot actually apply, which is worse
    // than a filter it refuses to offer.
    if (key !== 'view') params.delete('view');
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [router, pathname, searchParams]);

  // The text box is local so it stays responsive between keystrokes; the URL
  // is the source of truth for what has actually been searched.
  const [search, setSearch] = useState(applied);

  // Back, Forward, or a pasted link changed the URL from outside. The guard
  // keeps this from fighting the user mid-word, since the URL trails the box
  // by one debounce.
  useEffect(() => {
    setSearch((current) => (current.trim() === applied ? current : applied));
  }, [applied]);

  useEffect(() => {
    if (search.trim() === applied) return;
    const t = setTimeout(() => setParam('q', search.trim(), ''), 250);
    return () => clearTimeout(t);
  }, [search, applied, setParam]);

  const columnWidths = useColumnWidths(WIDTH_STORAGE_KEY, DEFAULT_WIDTHS);
  const tableWidth = COLUMNS.reduce((sum, c) => sum + (columnWidths.widths[c.key] ?? c.width), 0);

  /**
   * Guards against a stale page landing after the user has changed tabs. Each
   * load stamps the request it belongs to and discards its own result if the
   * filter has moved on — otherwise a slow "All" response arrives after a fast
   * "Quote" one and quietly fills the table with the wrong rows.
   */
  const requestId = useRef(0);

  const loadPage = useCallback(async (after: string | null) => {
    const mine = ++requestId.current;
    if (after) setLoadingMore(true); else setLoading(true);
    try {
      const page = await listOrdersPage({
        limit:  PAGE_SIZE,
        cursor: after,
        fields: 'list',
        status: filter === 'all' ? undefined : filter,
        search: applied || undefined,
        // Suborders belong under their parent, never in the top-level list.
        // Filtered by the server now, so a page of fifty is fifty rows the
        // list will actually show.
        parentOrderId: '',
        owner: owner || undefined,
        view:  view ?? undefined,
      });
      if (mine !== requestId.current) return;
      setOrders((prev) => (after ? [...prev, ...page.orders] : page.orders));
      setCursor(page.cursor);
      setError('');
    } catch (e) {
      if (mine === requestId.current) setError((e as Error).message);
    } finally {
      if (mine === requestId.current) { setLoading(false); setLoadingMore(false); }
    }
  }, [filter, applied, owner, view]);

  // Re-runs when the tab changes, which resets to the first page of that status.
  useEffect(() => { setOrders([]); setCursor(null); void loadPage(null); }, [loadPage]);

  // The tab counts come from Firestore aggregations — about eleven document
  // reads for the whole row, rather than the ten thousand it took to count
  // them in the browser. Loaded once; they do not change as pages are added.
  useEffect(() => {
    // Narrowed with the list. A tab reading "Booked 412" over nine rows is
    // worse than no number, because the count is what tells somebody whether
    // the filter took effect.
    countOrdersByStatus(owner || undefined).then(setCounts).catch(() => setCounts(null));
  }, [owner]);

  const visible = orders;
  const totalLabel = counts
    ? Object.values(counts).reduce((a, b) => a + b, 0).toLocaleString()
    : '…';

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900"><Bi>Orders</Bi></h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {totalLabel} {owner ? 'of their orders' : 'total orders'}
            <Es vars={{ n: totalLabel }}>{owner ? '{n} of their orders' : '{n} total orders'}</Es>
          </p>
        </div>
        <Link
          href="/dashboard/orders/new"
          data-es="New Order"
          className="inline-flex items-center gap-2 px-4 py-2 bg-brand-600 text-white text-sm font-semibold rounded-lg hover:bg-brand-700 transition"
        >
          + New Order
        </Link>
      </div>

      {/* Says whose loads these are. Without it a filtered list looks like the
          whole company's book and simply happens to be short — and the tab
          counts, which are narrowed too, would look wrong rather than scoped.
          The address is shown rather than a name: it is what the link carries,
          and resolving it would mean loading the directory to label one line. */}
      {owner && (
        <div className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900">
          <span>
            Only the loads held by{' '}
            <Link href={personHref(owner)} className="font-medium underline">
              {owner}
            </Link>
            {' '}— assigned to them, or on a client they own.
            <Es>Only the loads held by this person — assigned to them, or on a client they own.</Es>
          </span>
          <button
            onClick={() => setParam('owner', '', '')}
            data-es
            className="font-medium underline hover:no-underline"
          >
            Show all orders
          </button>
        </div>
      )}

      {/* Says which card this list came from. Without it a view looks like the
          whole book and simply happens to be short — the same trap the owner
          filter above would set. The cap is stated rather than hidden: a list
          that quietly stops at two hundred reads as a complete answer. */}
      {view && (
        <div className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900">
          <span>
            Showing <span className="font-semibold">{orderViewLabel(view)}</span>
            {visible.length >= 200 && (viewIsSorted(view)
              ? ' — the most recent 200'
              : ' — 200 of them')}.
            <Es vars={{ view: orderViewLabel(view) }}>{'Showing {view}'}</Es>
          </span>
          <button
            onClick={() => setParam('view', '', '')}
            data-es
            className="font-medium underline hover:no-underline"
          >
            Show all orders
          </button>
        </div>
      )}

      {/* Search */}
      <div className="mb-4">
        <input
          type="text"
          placeholder="Search by order number, customer, city, or commodity…"
          data-es="Search by order number, customer, city, or commodity"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full sm:w-96 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
        />
        {applied && !loading && (
          <span className="ml-3 text-xs text-gray-400">
            {visible.length}{cursor ? '+' : ''} matching
            {filter !== 'all' && ' in this tab'}
          </span>
        )}
      </div>

      {/* Filter tabs */}
      <div className="flex items-center gap-1 mb-6 overflow-x-auto whitespace-nowrap border-b border-gray-200 tab-scroll [&>*]:flex-shrink-0">
        {FILTER_TABS.map((tab) => (
          <button
            key={tab.value}
            onClick={() => setParam('status', tab.value, 'all')}
            data-es={tab.label}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition ${
              filter === tab.value
                ? 'border-brand-600 text-brand-700'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            {tab.label}
            {tab.value !== 'all' && counts && (
              <span className="ml-1.5 text-xs text-gray-400">
                {counts[tab.value] ?? 0}
              </span>
            )}
          </button>
        ))}

        {/* Only offered once there is something to undo. */}
        {columnWidths.customized && (
          <button
            onClick={columnWidths.reset}
            className="ml-auto mb-1 px-2 py-1 text-xs text-gray-400 hover:text-gray-700 transition"
            title="Put every column back to its standard width"
            data-es
          >
            Reset column widths
          </button>
        )}
      </div>

      {/* Table */}
      {loading ? (
        <div className="flex justify-center py-20">
          <div className="w-8 h-8 border-4 border-brand-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : error ? (
        <div className="rounded-lg bg-red-50 border border-red-200 p-4 text-sm text-red-600">{error}</div>
      ) : visible.length === 0 ? (
        <div className="text-center py-20">
          {applied ? (
            <>
              <p className="text-gray-400 text-sm">
                No orders match “{applied}”{filter !== 'all' && ' in this tab'}.
                <Es vars={{ q: applied }}>{'No orders match “{q}”'}</Es>
              </p>
              {/*
                Worth saying, because the tab is a filter the reader may have
                forgotten is on — and searching a tab that happens to be empty
                looks exactly like a search that found nothing anywhere.
              */}
              {filter !== 'all' && (
                <button
                  onClick={() => setParam('status', 'all', 'all')}
                  data-es
                  className="mt-3 text-sm text-brand-600 hover:underline"
                >
                  Search every status instead →
                </button>
              )}
            </>
          ) : (
            <>
              {/* "Create your first order" is the wrong offer when the list is
                  filtered to somebody else — the reader is not missing orders,
                  this colleague is not holding any. */}
              <p className="text-gray-400 text-sm">
                {owner
                  ? `${owner} holds no loads you can see${filter !== 'all' ? ' in this tab' : ''}.`
                  : 'No orders found.'}
                <Es>{owner ? 'This person holds no loads you can see.' : 'No orders found.'}</Es>
              </p>
              {!owner && (
                <Link href="/dashboard/orders/new" data-es className="mt-3 inline-block text-sm text-brand-600 hover:underline">
                  Create your first order →
                </Link>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          {/*
            `table-fixed` is what makes the widths stick: under the default auto
            layout the browser re-measures every column against its content and
            quietly overrides whatever the user dragged.
          */}
          <table className="min-w-full table-fixed divide-y divide-gray-100" style={{ width: tableWidth }}>
            <colgroup>
              {COLUMNS.map((col, i) => (
                <col
                  key={col.key}
                  // The trailing column is left unsized so it soaks up any slack
                  // when the window is wider than the columns need.
                  style={i === COLUMNS.length - 1 ? undefined : { width: columnWidths.widths[col.key] ?? col.width }}
                />
              ))}
            </colgroup>
            <thead className="bg-gray-50">
              <tr>
                {COLUMNS.map((col, i) => (
                  <ResizableTh
                    key={col.key}
                    columnKey={col.key}
                    label={col.label}
                    align={col.align}
                    resizable={i !== COLUMNS.length - 1}
                    controls={columnWidths}
                  />
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {visible.map((order) => (
                <tr key={order.id} className="hover:bg-gray-50 transition">
                  {/*
                    Cells clip or wrap rather than pushing their column wider —
                    under a fixed layout an overflowing cell spills across its
                    neighbour instead of resizing it. Free text wraps so a wider
                    column reveals more of it; short fixed values truncate.
                  */}
                  <td className="px-4 py-3 text-sm break-words">
                    {/* The profile picture only where a load has one. A
                        placeholder on every other row would put a column of
                        identical boxes down a list where most loads have no
                        pictures, and tell nobody anything. */}
                    {order.coverThumbUrl ? (
                      // min-w-0 + break-all so a column dragged narrow wraps
                      // the number under itself instead of spilling it across
                      // the Client column — a flex item will not shrink below
                      // its text otherwise.
                      <span className="flex items-center gap-2">
                        <OrderCoverThumb url={order.coverThumbUrl} size={28} className="shrink-0" />
                        <span className="min-w-0 break-all">
                          <OrderLink order={order} />
                        </span>
                      </span>
                    ) : (
                      <OrderLink order={order} />
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-800 break-words">{order.clientName || '—'}</td>
                  <td className="px-4 py-3 text-sm text-gray-600 break-words"
                    title={order.owners?.createdBy ? `Created by ${order.owners.createdBy.name}` : undefined}>
                    {ownerLabel(order)}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-600 break-words">{order.shipperName || '—'}</td>
                  <td className="px-4 py-3 text-sm text-gray-600 break-words">
                    {order.origin?.city}, {order.origin?.state}
                    <span className="mx-1 text-gray-300">→</span>
                    {order.destination?.city}, {order.destination?.state}
                    <ExtraStopsNote order={order} />
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-600 break-words">{order.commodity || '—'}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={order.status} />
                    {order.recordImport && <div className="mt-1"><RecordImportBadge /></div>}
                    {order.datPost && <div className="mt-1"><DatTag summary={order.datPost} order={order} /></div>}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-600 truncate">
                    {formatDate(order.pickupDate as { toDate: () => Date } | null)}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-800 font-medium truncate">
                    {formatCurrency(order.agreedRate)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={`/dashboard/orders/${order.id}`}
                      data-es
                      className="text-xs text-brand-600 hover:underline font-medium"
                    >
                      View →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/*
            A button rather than infinite scroll on purpose: this table is the
            screen brokers scan for a load they half-remember, and a list that
            grows under the scrollbar makes "somewhere near the bottom" a moving
            target. The count says how far in they are, so the number they read
            out to a colleague still means something.
          */}
          {cursor && (
            <div className="flex flex-col items-center gap-1 border-t border-gray-100 py-4">
              <button
                onClick={() => void loadPage(cursor)}
                disabled={loadingMore}
                className="px-4 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50 rounded-lg transition disabled:opacity-50"
              >
                {loadingMore ? 'Loading…' : `Load ${PAGE_SIZE} more`}
                <Es vars={{ n: PAGE_SIZE }}>{loadingMore ? 'Loading' : 'Load {n} more'}</Es>
              </button>
              <p className="text-xs text-gray-400">
                Showing {visible.length.toLocaleString()}
                {counts && (filter === 'all'
                  ? ` of ${totalLabel}`
                  : ` of ${(counts[filter] ?? 0).toLocaleString()}`)}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function OrdersPage() {
  // Suspense is required because the list reads its search text and status tab
  // out of useSearchParams(), which suspends on the server render. Same reason
  // as the Directory page.
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-20">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-500 border-t-transparent" />
        </div>
      }
    >
      <OrdersList />
    </Suspense>
  );
}
