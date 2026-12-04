'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, History, Megaphone } from 'lucide-react';
import DateField from '@/components/DateField';
import { Bi } from '@/components/spanish/Es';
import { datPostAction, getDatPost, type DatAction, type DatPostState } from '@/lib/datPostsClient';
import { useDateFormatters } from '@/lib/useDateFormatters';
import {
  DAT_EQUIPMENT, DAT_STATUS_LABEL, RATE_STEPS, STILL_NEEDED_AFTER_DAYS, blockingGaps, changedFields, datLines,
  equipmentShort, fromPrevious, gapKeys, isUp, pickupPassed, softGaps, whatsappText,
  type DatEquipment, type DatPost, type DatPostDetails, type DatPostStatus,
} from '@/types/datPost';

/**
 * Post to DAT, on the load's Carrier section — see src/types/datPost.ts.
 *
 * One card for both sides. The broker gets the form (filled in from the
 * load), the quick raises, "take it down", and the nudges when the pickup
 * date has passed or the post has sat for days. Admin and dispatch also get
 * the copy sheet — every line in DAT's order with "Copy and next" — and the
 * answers: posted, updated, taken down, or "need info".
 *
 * The days on the copy sheet are MM/DD on purpose, not the company date
 * format: they are what DAT's form takes, and what the old template said.
 * Everything else on the card goes through useDateFormatters().
 */

const INPUT = 'w-full rounded-lg border px-3 py-2 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 bg-white';
const BTN = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition disabled:opacity-50';
const PRIMARY = `${BTN} bg-brand-600 text-white hover:bg-brand-700`;
const PLAIN = `${BTN} border border-gray-300 text-gray-700 hover:bg-gray-50`;
const DAY = 24 * 60 * 60 * 1000;

const STATUS_TONE: Record<DatPostStatus, string> = {
  to_post: 'bg-amber-50 text-amber-700',
  posted: 'bg-green-50 text-green-700',
  to_update: 'bg-amber-50 text-amber-700',
  needs_info: 'bg-red-50 text-red-700',
  to_remove: 'bg-red-50 text-red-700',
  removed: 'bg-gray-100 text-gray-600',
};

const money = (n: number | null) => (n ? `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}` : '—');

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export default function DatPostCard({ orderId, orderEnded, onChanged }: {
  orderId: string;
  /** Cancelled or completed: nothing new can be asked. */
  orderEnded: boolean;
  /** The order's `datPost` tag moved; the page re-reads the order. */
  onChanged?: () => void;
}) {
  const { formatCalendarDate, formatDateTime } = useDateFormatters();
  const [data, setData] = useState<DatPostState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [form, setForm] = useState<DatPostDetails | null>(null);
  const [note, setNote] = useState('');
  const [already, setAlready] = useState(false);
  const [infoNote, setInfoNote] = useState('');
  const [askInfo, setAskInfo] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [copied, setCopied] = useState('');

  const load = useCallback(() => {
    getDatPost(orderId).then(setData).catch((e) => setError(e instanceof Error ? e.message : 'Could not load the DAT post'));
  }, [orderId]);
  useEffect(() => { load(); }, [load]);

  const act = useCallback(async (body: DatAction, label: string) => {
    setBusy(label); setError('');
    try {
      const { post, covered } = await datPostAction(orderId, body);
      setData((d) => (d ? { ...d, post, covered } : d));
      setForm(null); setNote(''); setAlready(false); setAskInfo(false); setInfoNote(''); setCursor(0);
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusy('');
    }
  }, [orderId, onChanged]);

  const flash = (key: string) => { setCopied(key); window.setTimeout(() => setCopied((c) => (c === key ? '' : c)), 1200); };

  if (!data) return error ? <p className="text-sm text-red-600">{error}</p> : null;
  const { post, covered, isDispatch, mayAsk } = data;
  const open = post && post.status !== 'removed' ? post : null;

  // Nothing on file and nothing to ask: say nothing at all.
  if (!open && (!mayAsk || covered || orderEnded) && !post) return null;

  const startForm = (from?: DatPostDetails) => {
    setForm(from ?? open?.asked ?? data.draft ?? null);
    setNote('');
    setError('');
  };

  return (
    <div id="dat" className="mt-5 rounded-xl border border-gray-200 bg-gray-50 p-4 scroll-mt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900">
          <Megaphone className="h-4 w-4 text-brand-600" /> Post to DAT
        </h3>
        {post && (
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${covered && isUp(post.status) ? 'bg-red-50 text-red-700' : STATUS_TONE[post.status]}`}>
            {covered && isUp(post.status) ? 'Covered, take it down' : DAT_STATUS_LABEL[post.status]}
          </span>
        )}
      </div>

      {error && <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {/* ── Nothing open: the way in ─────────────────────────────────── */}
      {!open && !form && (
        <div className="mt-2">
          {post?.status === 'removed' && (
            <p className="text-sm text-gray-500">
              Off DAT{post.closedAt ? ` since ${formatDateTime(new Date(post.closedAt))}` : ''}.
            </p>
          )}
          {mayAsk && !covered && !orderEnded ? (
            <>
              <p className="text-sm text-gray-600">
                <Bi>TTMS fills in the template from this load. Check it, pick the truck types, and dispatch gets the request.</Bi>
              </p>
              <button type="button" onClick={() => startForm()} className={`${PRIMARY} mt-3`}>
                <Megaphone className="h-4 w-4" /> {post ? 'Post it again' : 'Post to DAT'}
              </button>
            </>
          ) : null}
        </div>
      )}

      {/* ── A post on file ───────────────────────────────────────────── */}
      {open && !form && (
        <OpenPost
          post={open} data={data} busy={busy} act={act}
          formatCalendarDate={formatCalendarDate}
          onChange={() => startForm()}
          isDispatch={isDispatch} mayAsk={mayAsk} covered={covered}
          cursor={cursor} setCursor={setCursor} copied={copied} flash={flash}
          showAll={showAll} setShowAll={setShowAll}
          askInfo={askInfo} setAskInfo={setAskInfo} infoNote={infoNote} setInfoNote={setInfoNote}
        />
      )}

      {/* ── The form ─────────────────────────────────────────────────── */}
      {form && (
        <DatForm
          value={form} onChange={setForm} live={open?.live ?? null} draft={data.draft}
          previous={data.previous} note={note} setNote={setNote}
          isDispatch={isDispatch} already={already} setAlready={setAlready}
          busy={busy} onCancel={() => setForm(null)}
          onSend={() => act({ action: 'ask', details: form, note, alreadyPosted: already }, 'ask')}
          fromPrevious={(p) => setForm(fromPrevious(p, data.draft ?? form))}
        />
      )}

      {post && post.events.length > 0 && !form && (
        <div className="mt-3 border-t border-gray-200 pt-2">
          <button type="button" onClick={() => setShowHistory((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-gray-500 hover:text-gray-700">
            <History className="h-3.5 w-3.5" /> History ({post.events.length})
            {showHistory ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          {showHistory && (
            <ul className="mt-2 space-y-1">
              {[...post.events].reverse().map((e, i) => (
                <li key={i} className="flex flex-wrap gap-x-3 text-xs text-gray-600">
                  <span className="whitespace-nowrap text-gray-400">{formatDateTime(new Date(e.at))}</span>
                  <span className="min-w-0 flex-1">{e.text}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// ── A post on file ───────────────────────────────────────────────────────────

function OpenPost(p: {
  post: DatPost; data: DatPostState; busy: string; act: (b: DatAction, label: string) => Promise<void>;
  formatCalendarDate: (iso: string) => string;
  onChange: () => void; isDispatch: boolean; mayAsk: boolean; covered: boolean;
  cursor: number; setCursor: (n: number) => void; copied: string; flash: (k: string) => void;
  showAll: boolean; setShowAll: (b: boolean) => void;
  askInfo: boolean; setAskInfo: (b: boolean) => void; infoNote: string; setInfoNote: (s: string) => void;
}) {
  const { post, data, busy, act, isDispatch, mayAsk, covered } = p;
  const a = post.asked;
  const changes = changedFields(post.live, a);
  const passed = pickupPassed(a, data.today);
  const days = post.postedAt ? Math.floor((Date.now() - post.postedAt) / DAY) : 0;
  const stale = post.status === 'posted' && !covered && days >= STILL_NEEDED_AFTER_DAYS;
  const up = isUp(post.status);
  const last = a.pickupLatest || a.pickupEarliest;
  const dispatchTurn = isDispatch && (post.status === 'to_post' || post.status === 'to_update' || post.status === 'needs_info');
  const takeDownTurn = isDispatch && (post.status === 'to_remove' || (covered && up));
  const brokerCanAct = mayAsk && post.status !== 'to_remove';

  return (
    <div className="mt-2 space-y-3">
      <p className="text-sm text-gray-800">
        <span className="font-semibold">{a.originCity}, {a.originState}</span>
        <span className="mx-1 text-gray-400">→</span>
        <span className="font-semibold">{a.destCity}, {a.destState}</span>
        <span className="text-gray-500"> · {a.equipment.map(equipmentShort).join(', ')} · {money(a.rate)}</span>
        {post.requestedByName && <span className="text-gray-500"> · asked by {post.requestedByName}</span>}
      </p>

      {/* The nudges, most urgent first. */}
      {covered && up && (
        <Nudge tone="red">
          <Bi>This load has a carrier now (or it ended), and the post is still on DAT.</Bi>
          {mayAsk && post.status !== 'to_remove' && !isDispatch && (
            <button type="button" disabled={!!busy} onClick={() => act({ action: 'take_down' }, 'take_down')} className={`${PLAIN} mt-2`}>Ask to take it down</button>
          )}
        </Nudge>
      )}
      {post.status === 'needs_info' && (
        <Nudge tone="red">
          <span className="font-semibold">Dispatch needs more information:</span> &ldquo;{post.infoNote}&rdquo;
          {mayAsk && <div><button type="button" onClick={p.onChange} className={`${PLAIN} mt-2`}>Answer by changing the request</button></div>}
        </Nudge>
      )}
      {passed && !covered && (
        <Nudge tone="amber">
          The last pickup day on the post ({p.formatCalendarDate(last)}) has passed.
          {brokerCanAct && (
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={p.onChange} className={PLAIN}>Change the dates</button>
              <button type="button" disabled={!!busy} onClick={() => act({ action: 'take_down' }, 'take_down')} className={PLAIN}>Take it down</button>
            </div>
          )}
        </Nudge>
      )}
      {stale && !passed && (
        <Nudge tone="amber">
          On DAT for {days} days with no carrier. Still needed?
          {brokerCanAct && (
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" disabled={!!busy} onClick={() => act({ action: 'still_needed' }, 'still')} className={PLAIN}>Yes, still needed</button>
              <button type="button" disabled={!!busy} onClick={() => act({ action: 'take_down' }, 'take_down')} className={PLAIN}>Take it down</button>
            </div>
          )}
        </Nudge>
      )}

      {post.status === 'to_update' && changes.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="text-xs font-semibold text-amber-800">What changed</p>
          <ul className="mt-1 space-y-0.5 text-sm">
            {changes.map((c) => (
              <li key={c.label}><span className="text-gray-600">{c.label}:</span>{' '}
                <s className="text-gray-400">{c.from}</s> → <span className="font-semibold text-gray-900">{c.to}</span></li>
            ))}
          </ul>
        </div>
      )}
      {post.note && post.status !== 'posted' && post.status !== 'removed' && (
        <p className="text-sm text-gray-600">Note from {post.requestedByName || 'the broker'}: &ldquo;{post.note}&rdquo;</p>
      )}

      {/* ── The broker's buttons ─────────────────────────────────── */}
      {brokerCanAct && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={p.onChange} className={PLAIN}>Change</button>
          {post.live && !covered && RATE_STEPS.map((step) => (
            <button key={step} type="button" disabled={!!busy}
              onClick={() => act({ action: 'raise', amount: step }, `raise${step}`)}
              title={`Ask for the rate to go to ${money((a.rate ?? 0) + step)}`}
              className={PLAIN}>
              +${step.toLocaleString('en-US')}
            </button>
          ))}
          <button type="button" disabled={!!busy} onClick={() => act({ action: 'take_down' }, 'take_down')} className={PLAIN}>
            {up ? 'Take it down' : 'Withdraw'}
          </button>
          <WhatsAppButton details={a} note={post.note} heading={post.live ? 'PLEASE UPDATE THIS POST' : 'PLEASE POST TO DAT'} />
        </div>
      )}

      {/* ── Dispatch: the copy sheet ─────────────────────────────── */}
      {dispatchTurn && (
        <CopySheet
          post={post} cursor={p.cursor} setCursor={p.setCursor} copied={p.copied} flash={p.flash}
          onlyChanges={post.status === 'to_update' && !p.showAll}
          showAll={p.showAll} setShowAll={p.setShowAll}
        />
      )}
      {dispatchTurn && (
        <div className="flex flex-wrap items-center gap-2">
          {post.status === 'to_update' || (post.status === 'needs_info' && post.live) ? (
            <button type="button" disabled={!!busy} onClick={() => act({ action: 'posted', types: a.equipment }, 'posted')} className={PRIMARY}>
              <Check className="h-4 w-4" /> Updated on DAT
            </button>
          ) : (
            a.equipment.filter((t) => !post.postedTypes.includes(t)).map((t: DatEquipment) => (
              <button key={t} type="button" disabled={!!busy} onClick={() => act({ action: 'posted', types: [t] }, `posted${t}`)} className={PRIMARY}>
                <Check className="h-4 w-4" /> Posted {equipmentShort(t)}
              </button>
            ))
          )}
          {a.equipment.length > 1 && post.status === 'to_post' && post.postedTypes.length === 0 && (
            <button type="button" disabled={!!busy} onClick={() => act({ action: 'posted', types: a.equipment }, 'postedAll')} className={PLAIN}>
              Already posted, all of them
            </button>
          )}
          <button type="button" onClick={() => p.setAskInfo(!p.askInfo)} className={PLAIN}>Need info</button>
        </div>
      )}
      {isDispatch && p.askInfo && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <input value={p.infoNote} onChange={(e) => p.setInfoNote(e.target.value)} maxLength={500}
            placeholder="What do you need to know? e.g. which trailer, exact width"
            className={`${INPUT} border-gray-300`} />
          <button type="button" disabled={!!busy || !p.infoNote.trim()}
            onClick={() => act({ action: 'need_info', note: p.infoNote }, 'info')} className={PRIMARY}>
            Send to {post.requestedByName || 'the broker'}
          </button>
        </div>
      )}
      {isDispatch && (takeDownTurn || post.status === 'posted') && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={!!busy} onClick={() => act({ action: 'removed' }, 'removed')}
            className={takeDownTurn ? PRIMARY : PLAIN}>
            <Check className="h-4 w-4" /> Taken down from DAT
          </button>
        </div>
      )}
    </div>
  );
}

function Nudge({ tone, children }: { tone: 'red' | 'amber'; children: React.ReactNode }) {
  return (
    <div className={`rounded-lg border px-3 py-2 text-sm ${tone === 'red' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
      {children}
    </div>
  );
}

function WhatsAppButton({ details, note, heading }: { details: DatPostDetails; note: string; heading: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={PLAIN}
      onClick={async () => {
        if (await copyText(whatsappText(details, heading, note))) { setDone(true); window.setTimeout(() => setDone(false), 1500); }
      }}>
      <Copy className="h-4 w-4" /> {done ? 'Copied' : 'Copy for WhatsApp'}
    </button>
  );
}

/**
 * Every line in DAT's order with its own Copy, and one "Copy and next" that
 * walks down them, so dispatch pastes field after field without hunting for
 * the next button. On an update it starts with only the lines that changed.
 */
function CopySheet({ post, cursor, setCursor, copied, flash, onlyChanges, showAll, setShowAll }: {
  post: DatPost; cursor: number; setCursor: (n: number) => void; copied: string; flash: (k: string) => void;
  onlyChanges: boolean; showAll: boolean; setShowAll: (b: boolean) => void;
}) {
  const live = post.live ? datLines(post.live) : null;
  const all = datLines(post.asked);
  const lines = onlyChanges && live ? all.filter((l, i) => l.shown !== live[i].shown) : all;
  const at = Math.min(cursor, Math.max(lines.length - 1, 0));
  const copyLine = async (i: number) => {
    if (await copyText(lines[i].copy)) flash(lines[i].key);
  };

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-gray-500">{onlyChanges ? 'Lines that changed' : 'For DAT, in its order'}</p>
        <div className="flex flex-wrap gap-2">
          {post.status === 'to_update' && (
            <button type="button" onClick={() => { setShowAll(!showAll); setCursor(0); }} className="text-xs font-semibold text-brand-700 hover:underline">
              {showAll ? 'Only what changed' : 'Show every line'}
            </button>
          )}
          <button type="button" disabled={lines.length === 0}
            onClick={async () => { await copyLine(at); setCursor(Math.min(at + 1, lines.length - 1)); }}
            className={`${BTN} bg-brand-600 text-white hover:bg-brand-700 py-1.5`}>
            <Copy className="h-3.5 w-3.5" /> Copy and next
          </button>
        </div>
      </div>
      <dl className="divide-y divide-gray-100">
        {lines.map((l, i) => (
          <div key={l.key}
            className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-1.5 sm:grid-cols-[9rem_minmax(0,1fr)_auto] ${i === at ? 'bg-brand-50 -mx-2 px-2 rounded' : ''}`}>
            <dt className="col-span-2 text-xs text-gray-500 sm:col-span-1">{l.label}</dt>
            <dd className="min-w-0 break-words text-sm text-gray-900">{l.shown || <span className="text-gray-400">—</span>}</dd>
            <button type="button" disabled={!l.copy} onClick={() => { void copyLine(i); setCursor(Math.min(i + 1, lines.length - 1)); }}
              className="rounded-md border border-gray-200 px-2 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-40">
              {copied === l.key ? 'Copied' : 'Copy'}
            </button>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-gray-500">Truck types: {post.asked.equipment.map(equipmentShort).join(', ')} — one post each.</p>
    </div>
  );
}

// ── The form ─────────────────────────────────────────────────────────────────

function DatForm(p: {
  value: DatPostDetails; onChange: (d: DatPostDetails) => void; live: DatPostDetails | null; draft: DatPostDetails | null;
  previous: DatPostState['previous']; note: string; setNote: (s: string) => void;
  isDispatch: boolean; already: boolean; setAlready: (b: boolean) => void;
  busy: string; onCancel: () => void; onSend: () => void; fromPrevious: (d: DatPostDetails) => void;
}) {
  const d = p.value;
  const set = <K extends keyof DatPostDetails>(k: K, v: DatPostDetails[K]) => p.onChange({ ...d, [k]: v });
  const blocking = blockingGaps(d);
  const soft = softGaps(d);
  const gaps = useMemo(() => gapKeys(d), [d]);
  const changes = changedFields(p.live, d);
  const box = (k: keyof DatPostDetails) => `${INPUT} ${gaps.has(k) ? 'border-red-400' : 'border-gray-300'}`;
  const numIn = (k: 'lengthFt' | 'weightLbs' | 'rate') => (
    <input inputMode="decimal" value={d[k] ?? ''} className={box(k)}
      onChange={(e) => { const n = Number(e.target.value.replace(/[$,\s']/g, '')); set(k, e.target.value.trim() === '' || !Number.isFinite(n) ? null : n); }} />
  );
  const label = (text: string, auto = false) => (
    <span className="mb-1 flex items-center justify-between gap-2 text-xs font-medium text-gray-600">
      {text}{auto && <span className="font-normal text-brand-600">from the load</span>}
    </span>
  );

  return (
    <div className="mt-3 space-y-3">
      {p.previous.length > 0 && !p.live && (
        <label className="block">
          {label('Start from one of your earlier posts')}
          <select defaultValue="" className={`${INPUT} border-gray-300`}
            onChange={(e) => { const prev = p.previous.find((x) => x.orderId === e.target.value); if (prev) p.fromPrevious(prev.details); }}>
            <option value="">— No, use this load —</option>
            {p.previous.map((x) => (
              <option key={x.orderId} value={x.orderId}>
                {x.sameLane ? 'Same lane · ' : ''}{x.orderNumber} · {x.lane} · {x.details.equipment.map(equipmentShort).join(', ')} · {money(x.details.rate)}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-gray-500">Copies the truck, freight, comments and rate. The lane and dates stay this load&rsquo;s.</span>
        </label>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <fieldset className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2">
          <legend className="mb-1 text-xs font-medium text-gray-600">Origin</legend>
          <input aria-label="Origin city" placeholder="City" value={d.originCity} onChange={(e) => set('originCity', e.target.value)} className={box('originCity')} />
          <input aria-label="Origin state" placeholder="State" value={d.originState} onChange={(e) => set('originState', e.target.value)} className={box('originState')} />
          <input aria-label="Origin ZIP" placeholder="ZIP" value={d.originZip} onChange={(e) => set('originZip', e.target.value)} className={box('originZip')} />
        </fieldset>
        <fieldset className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2">
          <legend className="mb-1 text-xs font-medium text-gray-600">Destination</legend>
          <input aria-label="Destination city" placeholder="City" value={d.destCity} onChange={(e) => set('destCity', e.target.value)} className={box('destCity')} />
          <input aria-label="Destination state" placeholder="State" value={d.destState} onChange={(e) => set('destState', e.target.value)} className={box('destState')} />
          <input aria-label="Destination ZIP" placeholder="ZIP" value={d.destZip} onChange={(e) => set('destZip', e.target.value)} className={box('destZip')} />
        </fieldset>
        <label className="block">{label('Pickup earliest')}
          <DateField value={d.pickupEarliest} onChange={(v) => set('pickupEarliest', v)} className={box('pickupEarliest')} ariaLabel="Pickup earliest" />
        </label>
        <label className="block">{label('Pickup latest (empty = same day)')}
          <DateField value={d.pickupLatest} onChange={(v) => set('pickupLatest', v)} className={`${INPUT} border-gray-300`} ariaLabel="Pickup latest" />
        </label>
      </div>

      <div>
        {label('Truck types — one post each')}
        <div className={`flex flex-wrap gap-2 rounded-lg ${gaps.has('equipment') ? 'ring-2 ring-red-300 p-1' : ''}`}>
          {DAT_EQUIPMENT.map((e) => {
            const on = d.equipment.includes(e.id);
            return (
              <button key={e.id} type="button" aria-pressed={on}
                onClick={() => set('equipment', on ? d.equipment.filter((x) => x !== e.id) : [...d.equipment, e.id])}
                className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-gray-300 bg-white text-gray-600 hover:bg-gray-50'}`}>
                {e.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>{label('Full or partial')}
          <div className="flex overflow-hidden rounded-lg border border-gray-300">
            {[true, false].map((v) => (
              <button key={String(v)} type="button" aria-pressed={d.full === v} onClick={() => set('full', v)}
                className={`flex-1 px-3 py-2 text-sm font-semibold ${d.full === v ? 'bg-brand-600 text-white' : 'bg-white text-gray-600'}`}>
                {v ? 'Full' : 'Partial'}
              </button>
            ))}
          </div>
        </div>
        <label className="block">{label('Length (ft)')}{numIn('lengthFt')}</label>
        <label className="block">{label('Weight (lbs)')}{numIn('weightLbs')}</label>
        <label className="block">{label('Reference ID')}
          <input value={d.referenceId} onChange={(e) => set('referenceId', e.target.value)} placeholder="Your name or initials"
            className={box('referenceId')} />
        </label>
      </div>

      <label className="block">{label('Commodity')}
        <input value={d.commodity} onChange={(e) => set('commodity', e.target.value)} className={box('commodity')} />
      </label>

      <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3">
        <label className="block">{label('EXT')}
          <input value={d.extension} onChange={(e) => set('extension', e.target.value)} className={box('extension')} />
        </label>
        <label className="block">{label('Comments (TWIC, sizes, anything the truck must know)')}
          <textarea rows={2} value={d.comments} onChange={(e) => set('comments', e.target.value)} className={`${INPUT} border-gray-300`} />
        </label>
      </div>
      {!d.extension && (
        <p className="-mt-1 text-xs text-gray-500">Comments always start with your extension. Ask HR to add it to your profile and it will fill in by itself next time.</p>
      )}

      <div>
        {label('Rate/Trip — what we offer the truck')}
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-40">{numIn('rate')}</div>
          {RATE_STEPS.map((s) => (
            <button key={s} type="button" onClick={() => set('rate', (d.rate ?? 0) + s)} className={PLAIN}>+${s.toLocaleString('en-US')}</button>
          ))}
          {p.draft?.rate != null && d.rate === p.draft.rate && (
            <span className="text-xs text-brand-600">From the quote&rsquo;s carrier pay. Change it if you need to.</span>
          )}
          {p.draft?.rate != null && d.rate !== p.draft.rate && (
            <button type="button" onClick={() => set('rate', p.draft!.rate)} className="text-xs font-semibold text-brand-700 hover:underline">
              Back to the load&rsquo;s carrier pay ({money(p.draft.rate)})
            </button>
          )}
        </div>
      </div>

      <label className="block">{label('Note to dispatch (optional)')}
        <input value={p.note} onChange={(e) => p.setNote(e.target.value)} maxLength={500}
          placeholder={p.live ? 'e.g. please increase the rate' : 'e.g. please one post for RGN and one for SD'}
          className={`${INPUT} border-gray-300`} />
      </label>

      {p.live && changes.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
          <p className="text-xs font-semibold text-amber-800">Dispatch will see only this</p>
          <ul className="mt-1 space-y-0.5">
            {changes.map((c) => <li key={c.label}>{c.label}: <s className="text-gray-400">{c.from}</s> → <b>{c.to}</b></li>)}
          </ul>
        </div>
      )}

      {blocking.length > 0 && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          Fill in before sending: {blocking.join(', ')}.
        </p>
      )}
      {blocking.length === 0 && soft.length > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Dispatch may have to ask you for: {soft.join(', ')}. Fill them in now if you know them.
        </p>
      )}

      {p.isDispatch && (
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={p.already} onChange={(e) => p.setAlready(e.target.checked)} className="h-4 w-4" />
          I already put this on DAT myself
        </label>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!!p.busy || blocking.length > 0 || (!!p.live && changes.length === 0 && !p.note)}
          onClick={p.onSend} className={PRIMARY}>
          <Megaphone className="h-4 w-4" />
          {p.already ? 'Save as posted' : p.live ? 'Ask for an update' : `Ask dispatch to post${d.equipment.length > 1 ? ` (${d.equipment.length} posts)` : ''}`}
        </button>
        <button type="button" onClick={p.onCancel} className={PLAIN}>Cancel</button>
      </div>
    </div>
  );
}
