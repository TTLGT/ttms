'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import { fetchPlanRates } from '@/lib/dayPlans';
import { useDateFormatters } from '@/lib/useDateFormatters';
import { UserAvatar } from '@/components/settings/UserAvatar';
import { Bi } from '@/components/spanish/Es';
import { planRate, type PlanRatePerson, type PlanRateReply } from '@/types/dayPlan';

/**
 * Team plans → Month: for each person, how many of their working days in the
 * month had a plan shared — see `PlanRatePerson` in src/types/dayPlan.ts.
 *
 * It says "shared" everywhere, never "planned", because that is all TTMS can
 * know: somebody who keeps their plan to themselves reads as not shared. A
 * row opens to the days with nothing shared; a day opens that day's agenda.
 *
 * Filters (team, name) come from the Team plans bar above, as `onlyUids`.
 */

type Sort = 'name' | 'lowest';

function rateTone(rate: number | null): string {
  if (rate === null) return 'bg-gray-200';
  if (rate >= 80) return 'bg-green-500';
  if (rate >= 50) return 'bg-amber-400';
  return 'bg-red-400';
}

export default function TeamPlanMonth({ month, onlyUids, onOpenDay }: {
  month: string;
  onlyUids: Set<string> | null;
  onOpenDay: (date: string) => void;
}) {
  const { formatCalendarDate } = useDateFormatters();
  const [data, setData] = useState<PlanRateReply | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sort, setSort] = useState<Sort>('name');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    fetchPlanRates(month)
      .then((r) => { if (live) setData(r); })
      .catch((e) => { if (live) setError(e instanceof Error ? e.message : 'Could not load the month.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [month]);

  const teamName = (id: string | null) => data?.teams.find((t) => t.id === id)?.name ?? '';

  const rows = useMemo(() => {
    const list = (data?.people ?? []).filter((p) => !onlyUids || onlyUids.has(p.uid));
    if (sort === 'lowest') {
      // No working days yet sorts last: there is nothing to look into.
      return [...list].sort((a, b) => (planRate(a) ?? 101) - (planRate(b) ?? 101) || a.name.localeCompare(b.name));
    }
    return list;
  }, [data, onlyUids, sort]);

  const totals = useMemo(() => rows.reduce(
    (t, p) => ({ working: t.working + p.workingDays, shared: t.shared + p.sharedDays }),
    { working: 0, shared: 0 },
  ), [rows]);
  const teamRate = planRate({ workingDays: totals.working, sharedDays: totals.shared });

  if (loading && !data) {
    return (
      <div className="flex justify-center py-16">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-500 border-t-transparent" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
        <span className="flex-1">{error}</span>
        <button type="button" onClick={() => setError('')} aria-label="Dismiss"><X size={14} /></button>
      </div>
    );
  }
  if (!data) return null;
  if (!data.through) {
    return (
      <p className="rounded-xl border border-dashed border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
        <Bi>This month has not started yet.</Bi>
      </p>
    );
  }

  const row = (p: PlanRatePerson) => {
    const rate = planRate(p);
    const expanded = open === p.uid;
    return (
      <Fragment key={p.uid}>
        <tr className="align-middle">
          <td className="px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <UserAvatar photoPath={p.photoPath} fallback={p.name.charAt(0).toUpperCase()} size={28} name={p.name} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-gray-900">{p.name}</p>
                {teamName(p.teamId) && <p className="truncate text-xs text-gray-500">{teamName(p.teamId)}</p>}
              </div>
            </div>
          </td>
          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-gray-700">
            {p.sharedDays} / {p.workingDays}
          </td>
          <td className="w-56 px-3 py-2">
            {rate === null ? (
              <span data-es className="text-xs italic text-gray-400">No working days yet</span>
            ) : (
              <div className="flex items-center gap-2">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
                  <div className={`h-full rounded-full ${rateTone(rate)}`} style={{ width: `${rate}%` }} />
                </div>
                <span className="w-10 text-right text-sm font-semibold tabular-nums text-gray-900">{rate}%</span>
              </div>
            )}
          </td>
          <td className="px-3 py-2">
            {p.missed.length > 0 ? (
              <button type="button" onClick={() => setOpen(expanded ? null : p.uid)}
                className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">
                {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                {p.missed.length} day{p.missed.length === 1 ? '' : 's'} not shared
              </button>
            ) : rate !== null ? (
              <span data-es className="text-xs text-green-700">Every working day</span>
            ) : null}
          </td>
        </tr>
        {expanded && (
          <tr>
            <td colSpan={4} className="bg-gray-50 px-3 py-2">
              <div className="flex flex-wrap gap-1.5">
                {p.missed.map((d) => (
                  <button key={d} type="button" onClick={() => onOpenDay(d)}
                    className="rounded border border-gray-200 bg-white px-2 py-0.5 text-xs text-gray-700 hover:border-brand-300">
                    {formatCalendarDate(d)}
                  </button>
                ))}
              </div>
            </td>
          </tr>
        )}
      </Fragment>
    );
  };

  return (
    <div className={loading ? 'opacity-60' : ''}>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        {teamRate !== null && (
          <p className="text-sm text-gray-700">
            <span className="font-semibold tabular-nums">{teamRate}%</span>{' '}
            of working days shared, {totals.shared} of {totals.working}
            {data.through === data.today ? ', so far this month' : ''}
          </p>
        )}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-gray-600">
          <span data-es>Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}
            className="rounded-lg border-gray-200 py-1 text-xs text-gray-700 focus:border-brand-500 focus:ring-brand-500">
            <option data-es value="name">By name</option>
            <option data-es value="lowest">Lowest first</option>
          </select>
        </label>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
          <Bi>Nobody matches.</Bi>
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
              <tr>
                <th data-es className="px-3 py-2">Person</th>
                <th data-es className="px-3 py-2 text-right">Days shared</th>
                <th data-es className="px-3 py-2">Share rate</th>
                <th data-es className="px-3 py-2">Not shared</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">{rows.map(row)}</tbody>
          </table>
        </div>
      )}

      <p className="mt-3 text-xs text-gray-500">
        <Bi>Working days follow each person’s schedule, the standard week when they have none, and leave out public holidays and time off, pending included. Today counts once it is shared.</Bi>
      </p>
      <p className="mt-1 text-xs text-gray-500">
        <Bi>This counts days a plan was shared, not days planned: somebody who chose to keep their plan to themselves shows as not shared. It says nothing about whether the plan was done.</Bi>
      </p>
    </div>
  );
}
