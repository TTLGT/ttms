'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Clock, MoveHorizontal } from 'lucide-react';
import { wallClock, zoneGaps } from '@/types/clockChange';
import type { ClockChange, WallClock, ZoneId } from '@/types/clockChange';
import UsTimeZoneMap from './UsTimeZoneMap';
import TimeConverter from './TimeConverter';
import { useNow } from './useNow';
import { Bi } from '@/components/spanish/Es';

/*
 * The map and the converter side by side — the body of the clock change
 * banner, and the whole of the dashboard's US time zones section.
 *
 * Self-contained on purpose: it takes whose clock and which change, and asks
 * nobody anything, so it can move to the Broker Dashboard when that exists
 * without bringing the banner along.
 *
 * Two views of the map, switched above it and remembered per browser:
 * "Time difference" (the gaps, and before/after around a clock change) and
 * "Live time" (the clock in every zone, ticking). The live view is worked out
 * from the computer's own clock and the browser's zone data — no reads, no
 * server — and its timer stops while the tab is hidden or the view is off.
 */

const VIEW_KEY = 'ttms.timeZones.view';

export default function TimeZoneTool({
  viewerTz,
  viewerName,
  change,
  changeLabel,
}: {
  viewerTz: string;
  /** What to call the reader's own place in the live view ("Guatemala"). */
  viewerName?: string;
  /** A change near today, to show before and after; null for today's gaps only. */
  change: ClockChange | null;
  changeLabel: string | null;
}) {
  const [live, setLive] = useState(false);
  useEffect(() => {
    try { setLive(localStorage.getItem(VIEW_KEY) === 'live'); } catch { /* private window */ }
  }, []);
  const chooseView = (v: boolean) => {
    setLive(v);
    try { localStorage.setItem(VIEW_KEY, v ? 'live' : 'gap'); } catch { /* private window */ }
  };

  const now = useNow(live);
  // The live view is "right now", so a change next week is not part of it:
  // the gaps are today's, and the map draws no stripes.
  const gaps = useMemo(() => zoneGaps(viewerTz, live ? null : change), [viewerTz, live, change]);
  // Recomputed on the tick only when the minute (or a gap) could have moved;
  // `now` itself changes every second for the reader's own seconds.
  const minute = Math.floor(now / 60_000);
  const clocks = useMemo(() => {
    if (!live) return undefined;
    const out: Partial<Record<ZoneId, WallClock>> = {};
    for (const g of gaps) out[g.id] = wallClock(g.tz, viewerTz, minute * 60_000);
    return out;
  }, [live, gaps, viewerTz, minute]);
  const mine = live ? wallClock(viewerTz, viewerTz, now) : null;

  // Starts on a zone that moved, since that is what the reader came to see;
  // Eastern otherwise, where most of the freight is.
  const [selected, setSelected] = useState<ZoneId>(() => (gaps.find((g) => g.moved) ?? gaps[0]).id);
  useEffect(() => {
    if (!gaps.some((g) => g.id === selected)) setSelected((gaps.find((g) => g.moved) ?? gaps[0]).id);
  }, [gaps, selected]);

  const zone = gaps.find((g) => g.id === selected) ?? gaps[0];
  const anyStill = !live && gaps.some((g) => !g.moved) && gaps.some((g) => g.moved);

  const viewButton = (on: boolean, label: string, icon: ReactNode, pick: () => void) => (
    <button
      type="button"
      aria-pressed={on}
      data-es={label}
      onClick={pick}
      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
        on ? 'bg-white text-brand-600 shadow-sm' : 'text-gray-500 hover:text-gray-800'
      }`}
    >
      {icon}{label}
    </button>
  );

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="min-w-0">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
            {live ? <Bi>The time right now across the US</Bi> : <Bi>Your time difference with the US</Bi>}
          </p>
          <div className="inline-flex rounded-lg border border-gray-200 bg-gray-100 p-0.5" role="group" aria-label="Map view">
            {viewButton(!live, 'Time difference', <MoveHorizontal size={12} />, () => chooseView(false))}
            {viewButton(live, 'Live time', <Clock size={12} />, () => chooseView(true))}
          </div>
        </div>

        {mine && (
          <p className="mb-2 text-xs text-gray-500">
            <span data-es="Your time">Your time</span>
            {viewerName ? ` in ${viewerName}` : ''}:{' '}
            <span className="font-[family-name:var(--font-rajdhani)] text-base font-bold tabular-nums text-gray-900">{mine.withSeconds}</span>
          </p>
        )}

        <UsTimeZoneMap gaps={gaps} selected={selected} onSelect={setSelected} clocks={clocks} />

        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Time zones">
          {gaps.map((g) => {
            const on = g.id === selected;
            const c = clocks?.[g.id];
            return (
              <button
                key={g.id}
                type="button"
                aria-pressed={on}
                data-es={g.name}
                onClick={() => setSelected(g.id)}
                title={g.where}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                  on
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : 'border-gray-200 bg-white text-gray-700 hover:border-brand-500'
                }`}
              >
                {g.moved && <span className={`h-1.5 w-1.5 rounded-full ${on ? 'bg-white' : 'bg-amber-500'}`} aria-hidden />}
                {g.name}
                {/* The office has no place on the map, so its live clock is here. */}
                {c && <span className={`tabular-nums ${on ? 'text-white/80' : 'text-gray-400'}`}>{c.time}</span>}
              </button>
            );
          })}
        </div>

        <p className="mt-2 text-[11px] leading-snug text-gray-400">
          {anyStill && <><Bi>Striped: your time difference with that zone does not change.</Bi>{' '}</>}
          {live && <><Bi>Live from this computer’s clock. A clock change shows the moment it happens.</Bi>{' '}</>}
          <Bi>A few states, such as Texas, Florida and Tennessee, are split between two zones and are coloured by the one covering most of the state.</Bi>
        </p>
      </div>

      {/* Not keyed by zone: the time and direction someone set carry over as they click around the map. */}
      <TimeConverter zone={zone} viewerTz={viewerTz} changeLabel={!live && change ? changeLabel : null} />
    </div>
  );
}
