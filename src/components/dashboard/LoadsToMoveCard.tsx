'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, BellOff, ChevronDown, ChevronRight, Loader2, Search } from 'lucide-react';
import StatusBadge from '@/components/orders/StatusBadge';
import { Bi } from '@/components/spanish/Es';
import { announceOrderEvent, updateOrderStatus } from '@/lib/orders';
import { celebrate } from '@/lib/celebrate';
import { officeDay } from '@/types/fmcsa';
import { STATUS_LABEL, type OrderStatus } from '@/types/order';
import { compareMoves, moveHref, type LoadToMove, type LoadsToMove, type MoveWaiter } from '@/types/loadsToMove';

/**
 * The dashboard's "Loads to move" card — every open load the reader can see,
 * with its one next step and whose turn it is. Rules in src/types/loadsToMove.ts,
 * rows built in src/lib/loadsToMoveServer.ts as part of the dashboard summary.
 *
 * It replaced the "Needs Attention" alerts (2026-12-03), which only woke up in
 * the 48 hours before a pickup and used rules of their own.
 *
 * Every button but one opens the load at the place the work is done — the
 * review panel, the Carrier card, the Documents tab — because those steps have
 * their own checks and dialogs, and a second copy of them here would drift.
 * The exception is a plain status move with nothing behind it (In Transit,
 * Delivered, Completed), which goes through the same updateOrderStatus() as the
 * order page's button, so the server applies every guard it always does.
 *
 * Snoozing is per browser, like the break reminders: it hides one step of one
 * load until the next office day and records nothing. A load whose step
 * changes comes back at once, because the snooze is keyed on the step.
 */

type Filter = 'me' | 'other' | 'all';

const SNOOZE_KEY = 'ttms.loadsToMove.snoozed';
const SHOWN = 8;

const PIPE: OrderStatus[] = ['quote', 'booked', 'shipper_signed', 'carrier_signed', 'in_transit', 'delivered'];
const STEPS: OrderStatus[] = [...PIPE, 'completed'];

const WAITING: Record<Exclude<MoveWaiter, 'owner'>, string> = {
  dispatch: 'Waiting on dispatch',
  finance:  'Waiting on finance',
  client:   'Waiting on the client',
  carrier:  'Waiting on the carrier',
  driver:   'Waiting on the driver',
};

/** The button's words for each kind of step. Anything not listed opens the load. */
const BUTTON: Record<string, string> = {
  'quote': 'Open the quote',
  'quote-stale': 'Open the quote',
  'request-sa': 'Request SA',
  'client-returned': 'Open the review',
  'client-review': 'Review the SA',
  'client-review-changed': 'Review the SA',
  'find-carrier': 'Assign carrier',
  'request-ca': 'Request Rate Con',
  'carrier-returned': 'Open the review',
  'carrier-review': 'Review the sheet',
  'carrier-review-changed': 'Review the sheet',
  'driver-link': 'Send driver link',
  'pickup-late': 'Change the dates',
  'pod': 'Upload POD',
  'invoice': 'Upload invoice',
  'payments': 'Record payments',
  'no-owner': 'Assign an owner',
};

function readSnoozed(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(SNOOZE_KEY) || '{}') as Record<string, string>; } catch { return {}; }
}

const snoozeId = (r: LoadToMove) => `${r.id}:${r.move.key}`;

function span(ms: number): string {
  const h = Math.abs(ms) / 3_600_000;
  return h < 24 ? `${Math.max(1, Math.round(h))}h` : `${Math.round(h / 24)}d`;
}

/** "Pickup in 18h", red once it is a day off or gone by. */
function dueChip(r: LoadToMove, now: number): { text: string; tone: 'red' | 'amber' } | null {
  if (!r.due) return null;
  const word = r.due.kind === 'pickup' ? 'Pickup' : 'Delivery';
  const left = r.due.at - now;
  if (left < 0) return r.move.late ? { text: `${word} ${span(left)} ago`, tone: 'red' } : null;
  if (left <= 24 * 3_600_000) return { text: `${word} in ${span(left)}`, tone: 'red' };
  if (left <= 48 * 3_600_000) return { text: `${word} in ${span(left)}`, tone: 'amber' };
  return null;
}

export default function LoadsToMoveCard({ data, loading, onMoved }: {
  data: LoadsToMove | null;
  loading: boolean;
  /** Ask the page for a fresh summary after a status moved from here. */
  onMoved: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('me');
  const [stage, setStage] = useState<OrderStatus | null>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [snoozed, setSnoozed] = useState<Record<string, string>>({});
  const [now, setNow] = useState(() => Date.now());

  // After mount: localStorage is not there on the server.
  useEffect(() => { setSnoozed(readSnoozed()); }, []);
  // The chips count hours, so keep "now" roughly current on a page left open.
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 5 * 60_000); return () => clearInterval(t); }, []);

  const today = officeDay(now);
  const rows = useMemo(() => (data?.items ?? []).filter((r) => {
    const until = snoozed[snoozeId(r)];
    return !until || until <= today;
  }), [data, snoozed, today]);
  const hidden = (data?.items.length ?? 0) - rows.length;

  const mine = rows.filter((r) => r.forMe);
  const counts = { me: mine.length, other: rows.length - mine.length, all: rows.length };
  const officeView = (data?.items ?? []).some((r) => r.owners.length);

  const needle = q.trim().toLowerCase();
  const shown = rows
    .filter((r) => filter === 'all' || (filter === 'me' ? r.forMe : !r.forMe))
    .filter((r) => !stage || r.status === stage)
    .filter((r) => !needle || `${r.number} ${r.client} ${r.lane} ${r.owners.join(' ')}`.toLowerCase().includes(needle))
    .sort((a, b) => compareMoves(a, b, now));
  const visible = all ? shown : shown.slice(0, SHOWN);

  function snooze(r: LoadToMove) {
    // Until the next office day: stored as today, and shown again once
    // `today` has moved past it.
    const next = { ...readSnoozed(), [snoozeId(r)]: officeDay(now + 24 * 3_600_000) };
    // Drop the ones that have run out, so the key does not grow for ever.
    for (const [k, v] of Object.entries(next)) if (v <= today) delete next[k];
    try { localStorage.setItem(SNOOZE_KEY, JSON.stringify(next)); } catch { /* private window */ }
    setSnoozed(next);
    setOpen(null);
  }

  function unsnoozeAll() {
    try { localStorage.removeItem(SNOOZE_KEY); } catch { /* private window */ }
    setSnoozed({});
  }

  async function advance(r: LoadToMove) {
    const to = r.move.advanceTo;
    if (!to) return;
    setBusy(r.id); setError(null);
    try {
      await updateOrderStatus(r.id, to);
      if (to === 'delivered' || to === 'completed') celebrate(to === 'completed' ? 160 : 100);
      // A courtesy after the write, as on the order page; never awaited into it.
      void announceOrderEvent(r.id, 'status');
      onMoved();
    } catch (e: unknown) {
      setError(`${r.number}: ${e instanceof Error ? e.message : 'The status could not be changed.'}`);
    } finally {
      setBusy(null);
    }
  }

  const tab = (f: Filter, label: string) => (
    <button key={f} type="button" onClick={() => { setFilter(f); setAll(false); }} data-es={label}
      className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${filter === f ? 'bg-brand-600 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>
      {label} <span className={filter === f ? 'text-white/80' : 'text-gray-400'}>{counts[f]}</span>
    </button>
  );

  return (
    <section className="mb-6 rounded-2xl border border-gray-200 bg-white" aria-label="Loads to move">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
        <div>
          <h2 className="font-semibold text-gray-800"><Bi>Loads to move</Bi></h2>
          <p className="text-sm text-gray-500">
            <Bi>Every open load, with its next step and whose turn it is.</Bi>
          </p>
        </div>
        {data && data.total > data.items.length && (
          <p className="text-xs text-gray-400">Showing {data.items.length} of {data.total} open loads, worst first.</p>
        )}
      </div>

      {loading && !data ? (
        <div className="flex items-center gap-2 px-5 py-8 text-sm text-gray-400">
          <Loader2 size={16} className="animate-spin" /> <span data-es>Loading…</span>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5 px-5 pt-3">
            {PIPE.map((s) => {
              const n = rows.filter((r) => r.status === s).length;
              return (
                <button key={s} type="button" onClick={() => setStage(stage === s ? null : s)}
                  aria-pressed={stage === s} data-es={STATUS_LABEL[s]}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${stage === s ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                  {STATUS_LABEL[s]} <b className="ml-0.5">{n}</b>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-5 py-3">
            <div className="flex gap-1 rounded-xl border border-gray-200 p-1">
              {tab('me', 'Needs me')}{tab('other', 'Waiting on others')}{tab('all', 'All open')}
            </div>
            <label className="relative min-w-[12rem] flex-1">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} type="search"
                placeholder="Find a load, client or city" aria-label="Find a load"
                className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm focus:border-brand-500 focus:outline-none" />
            </label>
            {hidden > 0 && (
              <button type="button" onClick={unsnoozeAll} className="text-xs font-medium text-gray-500 hover:text-gray-700">
                <BellOff size={13} className="mr-1 inline" />{hidden} snoozed · show
              </button>
            )}
          </div>

          {error && <p className="border-b border-red-100 bg-red-50 px-5 py-2 text-sm text-red-700">{error}</p>}

          {visible.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-gray-500">
              {filter === 'me' && !needle && !stage
                ? <Bi>Nothing needs you right now. Every open load is waiting on someone else.</Bi>
                : rows.length === 0 ? <Bi>No open loads.</Bi> : <Bi>No loads match.</Bi>}
            </p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {visible.map((r) => (
                <Row key={r.id} r={r} now={now} officeView={officeView} expanded={open === r.id} busy={busy === r.id}
                  onToggle={() => setOpen(open === r.id ? null : r.id)}
                  onAdvance={() => void advance(r)} onSnooze={() => snooze(r)} />
              ))}
            </ul>
          )}

          {shown.length > SHOWN && (
            <button type="button" onClick={() => setAll(!all)}
              className="w-full border-t border-gray-100 py-2.5 text-sm font-medium text-brand-600 hover:bg-gray-50">
              {all ? 'Show fewer' : `Show all ${shown.length}`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function Row({ r, now, officeView, expanded, busy, onToggle, onAdvance, onSnooze }: {
  r: LoadToMove; now: number; officeView: boolean; expanded: boolean; busy: boolean;
  onToggle: () => void; onAdvance: () => void; onSnooze: () => void;
}) {
  const chip = dueChip(r, now);
  const href = moveHref(r.id, r.move.spot);
  const ownerWait = !r.forMe && r.move.who === 'owner';
  const waitLine = r.forMe ? null
    : ownerWait ? (r.owners.length ? `Waiting on ${r.owners[0]}` : 'Waiting on the owner')
    : WAITING[r.move.who as Exclude<MoveWaiter, 'owner'>];
  const sinceDays = r.since ? Math.floor((now - r.since) / 86_400_000) : 0;
  const stepAt = STEPS.indexOf(r.status);

  const primary = r.forMe && (r.move.advanceTo ? (
    <button type="button" onClick={(e) => { e.stopPropagation(); onAdvance(); }} disabled={busy}
      data-es={STATUS_LABEL[r.move.advanceTo]}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60">
      {busy && <Loader2 size={14} className="animate-spin" />}→ {STATUS_LABEL[r.move.advanceTo]}
    </button>
  ) : (
    <Link href={href} onClick={(e) => e.stopPropagation()} data-es={BUTTON[r.move.key] ?? 'Open load'}
      className="whitespace-nowrap rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-brand-700">
      {BUTTON[r.move.key] ?? 'Open load'}
    </Link>
  ));

  return (
    <li>
      <div role="button" tabIndex={0} aria-expanded={expanded} onClick={onToggle}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } }}
        className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-3 transition hover:bg-gray-50 md:grid-cols-[7.5rem_minmax(0,1.1fr)_minmax(0,1.5fr)_auto]">
        <div className="flex items-center gap-2 md:block">
          <span className="flex items-center gap-1 font-semibold text-brand-600">
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{r.number || '—'}
          </span>
          <span className="md:mt-1 md:block"><StatusBadge status={r.status} /></span>
        </div>
        <div className="col-span-2 min-w-0 md:col-span-1">
          <p className="truncate text-sm font-medium text-gray-900" data-learn-skip>{r.client || '—'}</p>
          <p className="truncate text-xs text-gray-500" data-learn-skip>
            {r.lane}{officeView && r.owners.length > 0 && ` · ${r.owners.join(', ')}`}
          </p>
        </div>
        <div className="col-span-2 min-w-0 md:col-span-1">
          <p className={`text-sm font-semibold ${r.move.late ? 'text-red-700' : 'text-gray-800'}`}>
            {r.move.late && <AlertTriangle size={13} className="mr-1 inline -translate-y-px" />}
            <span data-es>{r.move.action}</span>
          </p>
          <p className="text-xs text-gray-500">
            {waitLine && <span data-es={ownerWait ? undefined : waitLine}>{waitLine}</span>}
            {waitLine && sinceDays >= 1 && ` · ${sinceDays === 1 ? '1 day' : `${sinceDays} days`}`}
            {!waitLine && <span data-es>{r.move.why}</span>}
          </p>
          {chip && (
            <span className={`mt-1 inline-block whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-semibold ${chip.tone === 'red' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}`}>
              {chip.text}
            </span>
          )}
        </div>
        <div className="col-span-2 md:col-span-1 md:text-right">{primary}</div>
      </div>

      {expanded && (
        <div className="space-y-3 px-5 pb-4 md:pl-[9.25rem]">
          <ol className="flex flex-wrap gap-1" aria-label="Where the load is">
            {STEPS.map((s, i) => (
              <li key={s} data-es={STATUS_LABEL[s]}
                className={`rounded-md px-2 py-1 text-xs ${i < stepAt ? 'bg-emerald-50 text-emerald-700' : i === stepAt ? 'bg-brand-600 font-semibold text-white' : 'bg-gray-100 text-gray-500'}`}>
                {STATUS_LABEL[s]}
              </li>
            ))}
          </ol>
          {!r.forMe && <p className="text-sm text-gray-600" data-es>{r.move.why}</p>}
          {r.move.note && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800" data-learn-skip>
              <span data-es>Sent back:</span> {r.move.note}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Link href={moveHref(r.id, 'top')} data-es="Open load"
              className="rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
              Open load
            </Link>
            <button type="button" onClick={onSnooze} data-es="Snooze until tomorrow"
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
              <BellOff size={14} /> Snooze until tomorrow
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
