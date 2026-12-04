'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Megaphone } from 'lucide-react';
import { listDatPosts } from '@/lib/datPostsClient';
import { useDateFormatters } from '@/lib/useDateFormatters';
import { Bi } from '@/components/spanish/Es';
import { DAT_STATUS_LABEL, changedFields, equipmentShort, type DatPostRow } from '@/types/datPost';

/**
 * The DAT posts block on Approvals — see src/types/datPost.ts.
 *
 * Admin and dispatch see what is waiting on them first — take-downs (a
 * covered load still advertised costs calls nobody wants), then new posts,
 * then updates — and then everything else up on DAT, and what was closed in
 * the last fortnight. Brokers see the posts they asked for. Each row opens
 * the card on the load, where the work is done.
 */

const TODO: Record<'post' | 'update' | 'remove', { label: string; cls: string }> = {
  remove: { label: 'Take it down', cls: 'bg-red-50 text-red-700' },
  post: { label: 'New post', cls: 'bg-amber-50 text-amber-700' },
  update: { label: 'Update', cls: 'bg-brand-50 text-brand-700' },
};

export default function DatPostsSection() {
  const { formatDateTime } = useDateFormatters();
  const [data, setData] = useState<{ rows: DatPostRow[]; isDispatch: boolean } | null>(null);
  const [error, setError] = useState('');
  const [showClosed, setShowClosed] = useState(false);

  useEffect(() => {
    listDatPosts().then(setData).catch((e) => setError(e instanceof Error ? e.message : 'Could not load the DAT posts'));
  }, []);

  if (error) return <p className="mb-6 text-sm text-red-600">{error}</p>;
  if (!data || data.rows.length === 0) return null;

  const waiting = data.rows.filter((r) => r.todo);
  const rows = data.rows.filter((r) => showClosed || r.post.status !== 'removed');
  const closed = data.rows.length - data.rows.filter((r) => r.post.status !== 'removed').length;

  return (
    <section className="mb-6 rounded-xl border border-gray-200 bg-white p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-gray-900">
        <Megaphone className="h-4 w-4 text-brand-600" />
        {data.isDispatch ? `DAT posts (${waiting.length} waiting)` : 'Your DAT posts'}
      </h2>
      <p className="mb-3 mt-0.5 text-xs text-gray-500">
        <Bi>{data.isDispatch
          ? 'Loads brokers asked to post on DAT, changes to posts already up, and covered loads still on DAT. Open one to copy its lines into DAT.'
          : 'Where each load you asked to post on DAT stands.'}</Bi>
      </p>
      <ul className="divide-y divide-gray-100">
        {rows.map((r) => {
          const p = r.post;
          const a = p.asked;
          const changes = p.status === 'to_update' ? changedFields(p.live, a) : [];
          return (
            <li key={p.orderId}>
              <Link href={`/dashboard/orders/${p.orderId}#dat`}
                className="-mx-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded px-2 py-2.5 hover:bg-gray-50">
                <span className="font-mono text-sm font-semibold text-gray-900">{p.orderNumber}</span>
                <span className="min-w-0 flex-1 text-sm text-gray-700">
                  {a.originCity}, {a.originState} → {a.destCity}, {a.destState}
                  <span className="text-gray-500"> · {a.equipment.map(equipmentShort).join(', ')}{a.rate ? ` · $${a.rate.toLocaleString('en-US')}` : ''}</span>
                  {changes.length > 0 && (
                    <span className="block text-xs text-amber-800">
                      {changes.map((c) => `${c.label} ${c.from} → ${c.to}`).join(' · ')}
                    </span>
                  )}
                  {r.covered && p.status !== 'removed' && (
                    <span className="block text-xs text-red-700">Covered{r.carrierName ? ` by ${r.carrierName}` : ''}</span>
                  )}
                  {r.pickupPassed && !r.covered && <span className="block text-xs text-amber-800">Pickup date passed</span>}
                  {p.status === 'needs_info' && <span className="block text-xs text-red-700">Asked: &ldquo;{p.infoNote}&rdquo;</span>}
                </span>
                <span className="text-xs text-gray-500">{p.requestedByName} · {formatDateTime(new Date(p.updatedAt))}</span>
                {data.isDispatch && r.todo
                  ? <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TODO[r.todo].cls}`}>{TODO[r.todo].label}</span>
                  : <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-600">{DAT_STATUS_LABEL[p.status]}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
      {closed > 0 && (
        <button type="button" onClick={() => setShowClosed((v) => !v)} className="mt-2 text-xs font-semibold text-brand-700 hover:underline">
          {showClosed ? 'Hide the ones off DAT' : `Show ${closed} off DAT`}
        </button>
      )}
    </section>
  );
}
