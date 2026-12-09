'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CalendarDays, Check, Flag, History, Sparkles, Target, X } from 'lucide-react';
import { createMyTask, listMyTasks, saveMyPeriodPlan, tickMyPriority, updateMyTask } from '@/lib/personalTasks';
import { getMyPlanningDay } from '@/lib/planning';
import { useDateFormatters } from '@/lib/useDateFormatters';
import DateField from '@/components/DateField';
import { Bi } from '@/components/spanish/Es';
import { MAX_TASK_TITLE, formatTime, occurrencesBetween, outcomeOf, type PersonalTask } from '@/types/task';
import { WEEKDAY_SHORT, addMinutes, freeStarts, officeNowTime } from '@/types/planning';
import { officeToday } from '@/types/celebration';
import { DAILY_PLAN_CHANGED_EVENT } from '@/types/dailyPlan';
import {
  EMPTY_PERIOD_PLANS, MAX_PERIOD_TEXT, MAX_PRIORITIES, MAX_PRIORITY_TITLE, PERIOD_PLAN_OPEN_EVENT, PERIOD_TASKS_MADE_EVENT, periodAfter, periodEnd,
  periodInRange, periodLastDay, periodName, periodRelation, periodStartOf, planFor, defaultPeriod,
  type PeriodKind, type PeriodPlan, type PeriodPlanOpenDetail, type PeriodPlans,
} from '@/types/periodPlan';

/**
 * Guided weekly and monthly planning (board cards #153, #152) — see
 * src/types/periodPlan.ts for what a plan is and why it feeds the day.
 *
 * Mounted once in the dashboard layout for people on the Planner, and opened
 * by PERIOD_PLAN_OPEN_EVENT: the Today tab's "Plan my week" / "Plan my
 * month", the daily pop-up's "no priorities this week" line, and Friday's
 * close of the day. Five short steps:
 *
 *  1. **Which** week or month — this one, the next, or any other.
 *  2. **Look back** at the one before: its priorities (tick what got done)
 *     and what the list says happened — finished, not done, moved on. Two
 *     optional lines: what went well, what got in the way.
 *  3. **Look ahead**: the meetings and deadlines already in it.
 *  4. **Priorities**: up to three, with last period's unfinished ones and
 *     (for a week) the month's offered as one-tap starts.
 *  5. **Block time** (a week only): a day and a length for each priority,
 *     placed in that day's first free time as an ordinary task.
 *
 * Everything it writes is an ordinary save: the plan through
 * /api/me/planner/period, the blocks through /api/me/tasks. Finishing it
 * ticks the person's "Plan next week" / "Plan next month" slot Done, since
 * this was that planning.
 */

type Step = 'which' | 'back' | 'ahead' | 'priorities' | 'blocks' | 'done';

const BLOCK_MINUTES = [30, 60, 90, 120] as const;
const DEFAULT_BLOCK = 60;

interface Draft { id?: string; title: string; done: boolean }
interface Block { day: string | null; minutes: number }

function shiftDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function dowOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export default function PeriodPlanHost() {
  const [open, setOpen] = useState<PeriodPlanOpenDetail | null>(null);
  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<PeriodPlanOpenDetail>).detail;
      setOpen(d && (d.kind === 'week' || d.kind === 'month') ? d : { kind: 'week' });
    };
    window.addEventListener(PERIOD_PLAN_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(PERIOD_PLAN_OPEN_EVENT, onOpen);
  }, []);
  if (!open) return null;
  return <PeriodPlanFlow key={`${open.kind}:${open.start ?? ''}`} kind={open.kind} initialStart={open.start} onClose={() => setOpen(null)} />;
}

function PeriodPlanFlow({ kind, initialStart, onClose }: { kind: PeriodKind; initialStart?: string; onClose: () => void }) {
  const { formatCalendarDate } = useDateFormatters();
  const today = useMemo(() => officeToday(), []);
  const word = kind === 'week' ? 'week' : 'month';
  const [step, setStep] = useState<Step>('which');
  const [otherDay, setOtherDay] = useState('');
  const [start, setStart] = useState(() => (initialStart && periodInRange(kind, initialStart, today) ? initialStart : defaultPeriod(kind, today)));
  const [tasks, setTasks] = useState<PersonalTask[] | null>(null);
  const [plans, setPlans] = useState<PeriodPlans>(EMPTY_PERIOD_PLANS);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [success, setSuccess] = useState('');
  const [wentWell, setWentWell] = useState('');
  const [inTheWay, setInTheWay] = useState('');
  const [blocks, setBlocks] = useState<Record<number, Block>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ blocks: string[]; unplaced: number; slotTicked: boolean } | null>(null);
  /** What a failed save already wrote, so trying again writes nothing twice. */
  const saved = useRef<{ plan: boolean; blocks: Set<number>; slot: boolean }>({ plan: false, blocks: new Set(), slot: false });

  useEffect(() => {
    let live = true;
    listMyTasks().then((d) => { if (live) { setTasks(d.tasks); setPlans(d.periodPlans); } })
      .catch(() => { if (live) setTasks([]); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const existing = planFor(plans, kind, start);
  const before = periodAfter(kind, start, -1);
  const previous = planFor(plans, kind, before);
  const name = (s: string) => periodName(kind, s, formatCalendarDate);
  const range = (s: string) => `${formatCalendarDate(s)} – ${formatCalendarDate(periodEnd(kind, s))}`;

  /** Starting a period's plan: what is stored for it, else empty boxes. */
  const loadDraft = (s: string) => {
    const p = planFor(plans, kind, s);
    setDrafts(p ? p.priorities.map((x) => ({ ...x })) : []);
    setSuccess(p?.success ?? '');
    setWentWell(p?.wentWell ?? '');
    setInTheWay(p?.inTheWay ?? '');
    setBlocks({});
  };

  // ── Look back ──────────────────────────────────────────────────────────────
  const lookBack = useMemo(() => {
    if (!tasks) return null;
    const last = periodLastDay(kind, before);
    const inIt = tasks.filter((t) => t.kind === 'task' && !t.invitedBy && !t.planning && !!t.date && t.date >= before && t.date <= last);
    return {
      total: inIt.length,
      done: inIt.filter((t) => outcomeOf(t) === 'done').length,
      notDone: inIt.filter((t) => outcomeOf(t) === 'notdone').length,
      moved: inIt.filter((t) => outcomeOf(t) === 'rescheduled').length,
      open: inIt.filter((t) => t.status !== 'done').length,
    };
  }, [tasks, kind, before]);

  const [prevTicks, setPrevTicks] = useState<Record<string, boolean>>({});
  const tickPrevious = async (p: PeriodPlan, id: string, done: boolean) => {
    setPrevTicks((x) => ({ ...x, [id]: done }));
    try { setPlans(await tickMyPriority(kind, p.start, id, done)); }
    catch (e) { setPrevTicks((x) => ({ ...x, [id]: !done })); setError(e instanceof Error ? e.message : 'Could not save that.'); }
  };

  // ── Look ahead ─────────────────────────────────────────────────────────────
  const ahead = useMemo(() => {
    if (!tasks) return [];
    const last = periodLastDay(kind, start);
    const rows: { date: string; time: string | null; title: string; what: 'event' | 'deadline' | 'task' }[] = [];
    for (const t of tasks) {
      if (t.archived || t.inviteResponse === 'declined') continue;
      if (t.kind === 'event') {
        for (const d of occurrencesBetween(t, start, last)) rows.push({ date: d, time: t.time, title: t.title, what: 'event' });
        continue;
      }
      if (t.status === 'done') continue;
      if (t.dueDate && t.dueDate >= start && t.dueDate <= last) rows.push({ date: t.dueDate, time: t.dueTime ?? null, title: t.title, what: 'deadline' });
      else if (kind === 'week' && t.date && t.date >= start && t.date <= last) rows.push({ date: t.date, time: t.time, title: t.title, what: 'task' });
    }
    return rows.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '99').localeCompare(b.time ?? '99'));
  }, [tasks, kind, start]);
  const leftOpen = useMemo(
    () => (tasks ?? []).filter((t) => t.kind === 'task' && t.status !== 'done' && !t.archived && !t.invitedBy && !!t.date && t.date < today).length,
    [tasks, today],
  );

  // ── Priorities ─────────────────────────────────────────────────────────────
  const offers = useMemo(() => {
    const taken = new Set(drafts.map((d) => d.title.trim().toLowerCase()));
    const out: { title: string; why: string }[] = [];
    for (const p of previous?.priorities ?? []) {
      if (!p.done && !prevTicks[p.id]) out.push({ title: p.title, why: `Not finished last ${word}` });
    }
    if (kind === 'week') {
      // The month this week mostly falls in: its Wednesday decides.
      const month = planFor(plans, 'month', periodStartOf('month', shiftDays(start, 2)));
      for (const p of month?.priorities ?? []) if (!p.done) out.push({ title: p.title, why: 'This month’s priority' });
    }
    return out.filter((o, i) => !taken.has(o.title.toLowerCase()) && out.findIndex((x) => x.title === o.title) === i);
  }, [previous, prevTicks, kind, plans, start, drafts, word]);

  const setDraft = (i: number, title: string) => setDrafts((d) => {
    const next = [...d];
    next[i] = { ...(next[i] ?? { done: false }), title: title.slice(0, MAX_PRIORITY_TITLE) };
    return next;
  });
  const filled = drafts.filter((d) => d.title.trim());

  // ── Blocks (a week only) ───────────────────────────────────────────────────
  const weekDays = useMemo(() => Array.from({ length: 5 }, (_, i) => shiftDays(start, i)), [start]);
  const blockFor = (i: number): Block => blocks[i] ?? { day: null, minutes: DEFAULT_BLOCK };

  // ── Save ───────────────────────────────────────────────────────────────────
  const save = async () => {
    setBusy(true); setError('');
    try {
      if (!saved.current.plan) {
        setPlans(await saveMyPeriodPlan({ kind, start, priorities: filled.map((d) => ({ id: d.id, title: d.title.trim(), done: d.done })), success, wentWell, inTheWay }));
        saved.current.plan = true;
      }
      const made: string[] = [];
      let unplaced = 0;
      if (kind === 'week') {
        for (const [i, d] of drafts.entries()) {
          const b = blockFor(i);
          if (!d.title.trim() || !b.day || saved.current.blocks.has(i)) continue;
          // That day's first free stretch long enough, as the daily pop-up places things.
          const day = await getMyPlanningDay(b.day).catch(() => null);
          const time = day ? freeStarts(day, b.minutes, b.day === today ? officeNowTime() : null)[0] ?? null : null;
          if (!time) unplaced += 1;
          await createMyTask({
            kind: 'task', title: d.title.trim().slice(0, MAX_TASK_TITLE), date: b.day,
            time, endTime: time ? addMinutes(time, b.minutes) : null,
          });
          saved.current.blocks.add(i);
          made.push(`${WEEKDAY_SHORT[dowOf(b.day)]}${time ? ` ${formatTime(time)}` : ''} · ${d.title.trim()}`);
        }
        // The tasks exist now: a daily pop-up open underneath re-reads its list
        // so it stops offering these priorities as new tasks, and an open
        // Today or Tasks tab draws them without a reload.
        if (made.length > 0) {
          window.dispatchEvent(new Event(PERIOD_TASKS_MADE_EVENT));
          window.dispatchEvent(new Event(DAILY_PLAN_CHANGED_EVENT));
        }
      }
      // This was the planning the slot on the calendar was for: tick it Done.
      let slotTicked = saved.current.slot;
      if (!slotTicked) {
        const slotKind = kind === 'week' ? 'weekly' : 'monthly';
        const since = shiftDays(today, kind === 'week' ? -6 : -31);
        const slot = (tasks ?? []).find((t) => t.kind === 'task' && t.planning === slotKind && t.status !== 'done'
          && !!t.date && t.date <= today && t.date >= since);
        if (slot) {
          await updateMyTask(slot.id, { status: 'done', outcome: 'done' }).then(() => { slotTicked = true; }).catch(() => { /* the plan is saved; the slot can be ticked by hand */ });
        }
        saved.current.slot = slotTicked;
      }
      setResult({ blocks: made, unplaced, slotTicked });
      setStep('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your plan.');
    } finally {
      setBusy(false);
    }
  };

  // ── Drawing ────────────────────────────────────────────────────────────────
  const order: Step[] = kind === 'week' ? ['which', 'back', 'ahead', 'priorities', 'blocks'] : ['which', 'back', 'ahead', 'priorities'];
  const at = order.indexOf(step);
  const go = (s: Step) => { setError(''); setStep(s); };
  const rel = periodRelation(kind, start, today);

  let title: string;
  let sub: string;
  let body: React.ReactNode;
  let foot: React.ReactNode;

  if (!tasks) {
    title = kind === 'week' ? 'Plan your week' : 'Plan your month';
    sub = '';
    body = <div className="flex justify-center py-10"><div className="h-7 w-7 animate-spin rounded-full border-4 border-brand-500 border-t-transparent" /></div>;
    foot = null;
  } else if (step === 'which') {
    title = kind === 'week' ? 'Which week?' : 'Which month?';
    sub = kind === 'week'
      ? 'Three priorities for the week, so each day’s plan has something to aim at. About five minutes.'
      : 'Three priorities for the month. Each week’s plan starts from them. About ten minutes.';
    const here = periodStartOf(kind, today);
    const choices = [here, periodAfter(kind, here)];
    if (!choices.includes(start)) choices.push(start);
    const monthOptions = Array.from({ length: 5 }, (_, i) => periodAfter('month', here, i - 1));
    body = (
      <>
        <div className="grid gap-2 sm:grid-cols-2">
          {choices.map((s) => {
            const r = periodRelation(kind, s, today);
            const has = planFor(plans, kind, s);
            return (
              <button key={s} type="button" onClick={() => setStart(s)} aria-pressed={start === s}
                className={`rounded-xl border-2 px-3 py-2.5 text-left ${start === s ? 'border-brand-600 bg-brand-50' : 'border-gray-200 hover:border-brand-400'}`}>
                <span className="block text-sm font-bold text-gray-900" data-es>
                  {r === 'this' ? `This ${word}` : r === 'next' ? `Next ${word}` : name(s)}
                </span>
                <span className="block text-xs text-gray-500">{kind === 'week' ? range(s) : name(s)}</span>
                {has && <span className="mt-0.5 block text-xs font-semibold text-green-700"><Check size={11} className="mr-0.5 inline" />Planned · {has.priorities.length} {has.priorities.length === 1 ? 'priority' : 'priorities'}</span>}
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-gray-600">
          <span data-es>{kind === 'week' ? 'Another week' : 'Another month'}</span>
          {kind === 'week' ? (
            <DateField value={otherDay} ariaLabel="Any day in the week"
              onChange={(v) => {
                setOtherDay(v); setError('');
                if (!v) return;
                const s = periodStartOf('week', v);
                if (periodInRange('week', s, today)) setStart(s); else setError('Pick a week from last week to two months ahead.');
              }}
              className="w-40 rounded-lg border border-gray-300 px-2 py-1 text-sm" />
          ) : (
            <select value={start} onChange={(e) => setStart(e.target.value)} aria-label="Month"
              className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm">
              {monthOptions.map((s) => <option key={s} value={s}>{name(s)}</option>)}
            </select>
          )}
        </div>
        {existing && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <Bi>{kind === 'week' ? 'That week already has a plan. You’ll start from it, and saving replaces it.' : 'That month already has a plan. You’ll start from it, and saving replaces it.'}</Bi>
          </p>
        )}
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      </>
    );
    foot = (
      <>
        <span className="flex-1" />
        <button type="button" onClick={() => { loadDraft(start); go('back'); }} data-es
          className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-brand-700">
          {rel ? `Plan ${rel} ${word}` : `Plan ${name(start)}`}
        </button>
      </>
    );
  } else if (step === 'back') {
    title = kind === 'week' ? 'How did last week go?' : 'How did last month go?';
    sub = `${kind === 'week' ? range(before) : name(before)}. Two minutes, so the next plan learns from it.`;
    const lb = lookBack;
    body = (
      <>
        {previous ? (
          <div className="mb-4">
            <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400" data-es>Its priorities</p>
            <ul className="space-y-1.5">
              {previous.priorities.map((p) => {
                const done = prevTicks[p.id] ?? p.done;
                return (
                  <li key={p.id}>
                    <button type="button" onClick={() => void tickPrevious(previous, p.id, !done)} aria-pressed={done}
                      className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm ${done ? 'border-green-300 bg-green-50 text-gray-500 line-through' : 'border-gray-200 text-gray-900 hover:border-brand-400'}`}>
                      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 ${done ? 'border-green-600 bg-green-600 text-white' : 'border-gray-400'}`}>
                        {done && <Check size={12} strokeWidth={3} />}
                      </span>
                      {p.title}
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="mt-1 text-xs text-gray-500"><Bi>Tick what got done. Anything left is offered again for this plan.</Bi></p>
          </div>
        ) : (
          <p className="mb-4 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-600">
            <Bi>{kind === 'week' ? 'Last week had no plan. This is a good week to start.' : 'Last month had no plan. This is a good month to start.'}</Bi>
          </p>
        )}
        {lb && lb.total > 0 && (
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Finished" value={lb.done} tone="green" />
            <Stat label="Not done" value={lb.notDone} tone="gray" />
            <Stat label="Moved on" value={lb.moved} tone="gray" />
            <Stat label="Still open" value={lb.open} tone={lb.open ? 'amber' : 'gray'} />
          </div>
        )}
        <label className="block text-sm font-semibold text-gray-900"><Bi>What went well?</Bi>
          <input value={wentWell} onChange={(e) => setWentWell(e.target.value.slice(0, MAX_PERIOD_TEXT))} maxLength={MAX_PERIOD_TEXT}
            placeholder="Optional" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-normal focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500" />
        </label>
        <label className="mt-3 block text-sm font-semibold text-gray-900"><Bi>What got in the way?</Bi>
          <input value={inTheWay} onChange={(e) => setInTheWay(e.target.value.slice(0, MAX_PERIOD_TEXT))} maxLength={MAX_PERIOD_TEXT}
            placeholder="Optional" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-normal focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500" />
        </label>
        <p className="mt-2 text-xs text-gray-500"><Bi>Only you see these answers.</Bi></p>
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      </>
    );
    foot = (
      <>
        <BackButton onClick={() => go('which')} />
        <span className="flex-1" />
        <button type="button" onClick={() => go('ahead')} data-es className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-brand-700">
          Next: what’s coming
        </button>
      </>
    );
  } else if (step === 'ahead') {
    title = 'What’s coming';
    sub = `${kind === 'week' ? range(start) : name(start)}: what is already on your calendar.`;
    const shown = ahead.slice(0, 40);
    body = (
      <>
        {shown.length === 0 ? (
          <p className="rounded-lg bg-gray-50 px-3 py-3 text-sm text-gray-600">
            <Bi>{kind === 'week' ? 'Nothing is on your calendar for that week yet: no meetings, no deadlines.' : 'Nothing is on your calendar for that month yet: no meetings, no deadlines.'}</Bi>
          </p>
        ) : (
          <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200">
            {shown.map((r, i) => (
              <li key={`${r.date}-${i}`} className="flex items-center gap-3 px-3 py-1.5 text-sm">
                <span className="w-28 shrink-0 text-xs tabular-nums text-gray-500">
                  {WEEKDAY_SHORT[dowOf(r.date)]} {formatCalendarDate(r.date)}{r.time ? ` ${formatTime(r.time)}` : ''}
                </span>
                <span className="min-w-0 flex-1 truncate text-gray-800">{r.title}</span>
                {r.what === 'event' && <CalendarDays size={13} className="shrink-0 text-brand-600" aria-label="Event" />}
                {r.what === 'deadline' && <span className="shrink-0 text-[10px] font-bold uppercase text-red-600" data-es>Due</span>}
              </li>
            ))}
          </ul>
        )}
        {ahead.length > shown.length && <p className="mt-1 text-xs text-gray-500">And {ahead.length - shown.length} more on the Calendar.</p>}
        {leftOpen > 0 && (
          <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <History size={13} className="mt-0.5 shrink-0" />
            <span>{leftOpen} {leftOpen === 1 ? 'task is' : 'tasks are'} still open from earlier days. Close or move them from the Today tab, or make finishing them a priority.</span>
          </p>
        )}
      </>
    );
    foot = (
      <>
        <BackButton onClick={() => go('back')} />
        <span className="flex-1" />
        <button type="button" onClick={() => go('priorities')} data-es className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-brand-700">
          Next: priorities
        </button>
      </>
    );
  } else if (step === 'priorities') {
    title = kind === 'week' ? 'Three priorities for the week' : 'Three priorities for the month';
    sub = kind === 'week'
      ? 'Outcomes, not chores: “Win two new reefer clients”, not “Make calls”. Each morning’s plan will offer them.'
      : 'The few results that would make the month a good one. Each week’s plan will offer them.';
    body = (
      <>
        <ol className="space-y-2">
          {Array.from({ length: MAX_PRIORITIES }, (_, i) => (
            <li key={i} className="flex items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{i + 1}</span>
              <input value={drafts[i]?.title ?? ''} onChange={(e) => setDraft(i, e.target.value)} maxLength={MAX_PRIORITY_TITLE}
                aria-label={`Priority ${i + 1}`} placeholder={i === 0 ? 'The one that matters most' : 'Optional'}
                className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500" />
              {drafts[i]?.done && <span className="text-xs font-semibold text-green-700" data-es>Done</span>}
            </li>
          ))}
        </ol>
        {offers.length > 0 && (
          <div className="mt-3">
            <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-gray-400"><Sparkles size={11} className="mr-1 inline" /><span data-es>Start from</span></p>
            <div className="flex flex-wrap gap-1.5">
              {offers.map((o) => (
                <button key={o.title} type="button" disabled={filled.length >= MAX_PRIORITIES}
                  onClick={() => {
                    const i = drafts.findIndex((d) => !d.title.trim());
                    setDraft(i === -1 ? drafts.length : i, o.title);
                  }}
                  title={o.why}
                  className="rounded-full border border-dashed border-gray-400 px-2.5 py-1 text-xs text-gray-700 hover:border-brand-500 disabled:opacity-40">
                  + {o.title} <span className="text-gray-400">· {o.why}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <label className="mt-4 block text-sm font-semibold text-gray-900">
          <Bi>{kind === 'week' ? 'This week is a success if…' : 'This month is a success if…'}</Bi>
          <input value={success} onChange={(e) => setSuccess(e.target.value.slice(0, MAX_PERIOD_TEXT))} maxLength={MAX_PERIOD_TEXT} placeholder="Optional"
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-normal focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500" />
        </label>
        <p className="mt-2 text-xs text-gray-500"><Bi>Your priorities are private. They are not part of the day plan you share with your manager.</Bi></p>
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      </>
    );
    foot = (
      <>
        <BackButton onClick={() => go('ahead')} />
        <span className="flex-1" />
        {kind === 'week' ? (
          <button type="button" disabled={!filled.length} onClick={() => go('blocks')} data-es
            className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-40">
            {filled.length ? 'Next: block time' : 'Name at least one'}
          </button>
        ) : (
          <button type="button" disabled={!filled.length || busy} onClick={() => void save()} data-es
            className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-40">
            {busy ? 'Saving…' : filled.length ? 'Save my month' : 'Name at least one'}
          </button>
        )}
      </>
    );
  } else if (step === 'blocks') {
    title = 'Block time for them';
    sub = 'A priority with no time on the calendar is a wish. Pick a day for each; it goes in that day’s first free time.';
    body = (
      <>
        <ul className="space-y-3">
          {drafts.map((d, i) => {
            if (!d.title.trim()) return null;
            const b = blockFor(i);
            return (
              <li key={i} className="rounded-xl border border-gray-200 p-3">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-gray-900"><Flag size={13} className="text-brand-600" />{d.title}</p>
                <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label={`Which day for ${d.title}`}>
                  {weekDays.map((day) => {
                    const gone = day < today;
                    return (
                      <button key={day} type="button" role="radio" aria-checked={b.day === day} disabled={gone}
                        onClick={() => setBlocks((x) => ({ ...x, [i]: { ...b, day } }))}
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-medium disabled:opacity-30 ${b.day === day ? 'border-brand-600 bg-brand-600 text-white' : 'border-gray-300 text-gray-700 hover:border-brand-500'}`}>
                        {WEEKDAY_SHORT[dowOf(day)]} {Number(day.slice(8, 10))}
                      </button>
                    );
                  })}
                  <button type="button" role="radio" aria-checked={!b.day} onClick={() => setBlocks((x) => ({ ...x, [i]: { ...b, day: null } }))} data-es
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${!b.day ? 'border-gray-600 bg-gray-600 text-white' : 'border-gray-300 text-gray-600 hover:border-gray-500'}`}>
                    No block
                  </button>
                </div>
                {b.day && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-gray-600">
                    <span data-es>How long</span>
                    {BLOCK_MINUTES.map((m) => (
                      <button key={m} type="button" onClick={() => setBlocks((x) => ({ ...x, [i]: { ...b, minutes: m } }))} aria-pressed={b.minutes === m}
                        className={`rounded-full border px-2 py-0.5 ${b.minutes === m ? 'border-brand-600 bg-brand-50 font-semibold text-brand-800' : 'border-gray-300 hover:border-brand-500'}`}>
                        {m < 60 ? `${m} min` : `${m / 60} h`}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-xs text-gray-500"><Bi>Each block is an ordinary task with that priority’s name. Move it on the Calendar if the week changes.</Bi></p>
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      </>
    );
    foot = (
      <>
        <BackButton onClick={() => go('priorities')} />
        <span className="flex-1" />
        <button type="button" disabled={busy} onClick={() => void save()} data-es
          className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50">
          {busy ? 'Saving…' : 'Save my week'}
        </button>
      </>
    );
  } else {
    title = kind === 'week' ? 'Week planned' : 'Month planned';
    sub = kind === 'week' ? range(start) : name(start);
    body = (
      <div className="text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-600 text-white"><Target size={28} /></div>
        <ol className="mx-auto mt-3 max-w-sm list-decimal space-y-0.5 pl-5 text-left text-sm font-semibold text-gray-900">
          {filled.map((d) => <li key={d.title}>{d.title}</li>)}
        </ol>
        {result && result.blocks.length > 0 && (
          <div className="mx-auto mt-3 max-w-sm text-left">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400" data-es>On your calendar</p>
            <ul className="mt-1 space-y-0.5 text-sm text-gray-700">{result.blocks.map((b) => <li key={b}>{b}</li>)}</ul>
            {result.unplaced > 0 && (
              <p className="mt-1 text-xs text-amber-800">{result.unplaced === 1 ? 'One day had' : `${result.unplaced} days had`} no free time left, so {result.unplaced === 1 ? 'that one is' : 'those are'} on the day with no time. Give {result.unplaced === 1 ? 'it' : 'them'} one on the Calendar.</p>
            )}
          </div>
        )}
        <p className="mt-3 text-sm text-gray-600">
          {kind === 'week'
            ? <Bi>Each morning’s plan will offer these. Tick them off on the Today tab as they get done.</Bi>
            : <Bi>Each week’s plan will offer these. Tick them off on the Today tab as they get done.</Bi>}
        </p>
        {result?.slotTicked && (
          <p className="mt-1 text-xs text-gray-500">
            <Bi>{kind === 'week' ? 'Your “Plan next week” task is ticked Done.' : 'Your “Plan next month” task is ticked Done.'}</Bi>
          </p>
        )}
      </div>
    );
    foot = (
      <>
        <span className="flex-1" />
        <button type="button" autoFocus onClick={onClose} data-es className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-bold text-white hover:bg-brand-700">
          Back to work
        </button>
      </>
    );
  }

  return (
    <div className="fixed inset-0 z-[55] flex items-center justify-center bg-[rgba(6,12,28,.58)] p-3 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="period-plan-title">
      <div className="flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="shrink-0 bg-gradient-to-br from-brand-900 to-brand-700 px-5 pb-3 pt-4 text-white">
          <div className="flex items-start gap-2">
            <p className="flex-1 text-[11px] font-bold uppercase tracking-wider text-amber-300">
              <span data-es>{kind === 'week' ? 'Plan your week' : 'Plan your month'}</span>
              {step !== 'which' && <> · {kind === 'week' ? range(start) : name(start)}</>}
            </p>
            {step !== 'done' && (
              <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="-mr-1 -mt-1 rounded p-1 text-white/70 hover:bg-white/10 hover:text-white">
                <X size={18} />
              </button>
            )}
          </div>
          <h2 id="period-plan-title" className="mt-0.5 text-2xl font-bold leading-tight"><Bi>{title}</Bi></h2>
          {/* Fixed subtitles have Spanish; ones carrying dates simply show none. */}
          {sub && <p className="mt-0.5 text-sm text-brand-100"><Bi>{sub}</Bi></p>}
          {step !== 'done' && tasks && (
            <div className="mt-3 flex gap-1.5">
              {order.map((s, i) => <span key={s} className={`h-1.5 flex-1 rounded-full ${i <= at ? 'bg-amber-300' : 'bg-white/20'}`} />)}
            </div>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{body}</div>
        {foot && <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-gray-200 bg-gray-50 px-5 py-3">{foot}</div>}
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: 'green' | 'gray' | 'amber' }) {
  const color = { green: 'text-green-700', gray: 'text-gray-700', amber: 'text-amber-700' }[tone];
  return (
    <div className="rounded-lg bg-gray-50 px-3 py-2 text-center">
      <p className={`text-lg font-bold tabular-nums ${color}`}>{value}</p>
      <p className="text-[11px] text-gray-500" data-es>{label}</p>
    </div>
  );
}

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} data-es className="inline-flex items-center gap-1 text-sm font-medium text-gray-500 hover:text-gray-800">
      <ArrowLeft size={14} /> Back
    </button>
  );
}
