/*
 * Week and month plans — the guided weekly and monthly planning (2026-12-01,
 * board cards #153 and #152). Pure rules: no Firestore, no React, so the
 * route and the browser read the same ones.
 *
 * **Why this exists.** The daily pop-up plans one day at a time, and on its
 * own it cannot tell whether a week of busy days added up to anything. A
 * week plan names up to three priorities for the week; a month plan up to
 * three for the month. The month's feed the week's (offered when the week is
 * planned), and the week's feed the day's (the planning pop-up offers them,
 * and puts one in the suggested 3). That chain is the whole point: month →
 * week → today.
 *
 * **What it is not.** A priority is a line of the person's own words, ticked
 * done by them. It is not a task, and nothing reads the list to decide it is
 * done — a week's priority ("Win two new reefer clients") is rarely one task.
 * Tasks made from one are ordinary tasks with the same title.
 *
 * **Private, like the list.** Stored on the list's parent document as
 * `personalTasks/{uid}.periodPlans`, read with the list (no extra read) and
 * written only through `/api/me/planner/period`, with the uid off the ID
 * token. It is never copied into a shared day plan, and no manager screen
 * reads it. Sharing a week's priorities would be a separate decision with its
 * own disclosure, like `DAY_PLAN_DISCLOSURE`.
 *
 * The planning *slots* (src/types/planning.ts — "Plan next week" on Friday
 * afternoon, with its reminder) stay exactly as they were. They say when to
 * plan; this is the planning. Finishing the guided flow ticks the slot Done.
 */

import { mondayOf } from './dayPlan';

export const PERIOD_KINDS = ['week', 'month'] as const;
export type PeriodKind = typeof PERIOD_KINDS[number];

export function isPeriodKind(v: unknown): v is PeriodKind {
  return typeof v === 'string' && (PERIOD_KINDS as readonly string[]).includes(v);
}

/** Three, like Today's 3: the point is choosing, and a list of eight is a to-do list. */
export const MAX_PRIORITIES = 3;
export const MAX_PRIORITY_TITLE = 200;
/** The "this week is a success if…" line and each look-back answer. */
export const MAX_PERIOD_TEXT = 300;
/**
 * How many plans of each kind are kept: the one being planned, the current
 * one, the one before it (which the next look-back reads) and one spare.
 * Older ones are dropped on save — this is a plan, not an archive.
 */
export const KEEP_PLANS = 4;

export interface PeriodPriority {
  id: string;
  title: string;
  done: boolean;
}

export interface PeriodPlan {
  kind: PeriodKind;
  /** The Monday of the week, or the first of the month, `YYYY-MM-DD`. */
  start: string;
  priorities: PeriodPriority[];
  /** "This week is a success if…" — optional. */
  success: string;
  /** About the period before this one, answered while planning this one. Optional. */
  wentWell: string;
  inTheWay: string;
  /** ISO time it was last saved. */
  plannedAt: string;
}

export interface PeriodPlans {
  week: PeriodPlan[];
  month: PeriodPlan[];
}

export const EMPTY_PERIOD_PLANS: PeriodPlans = { week: [], month: [] };

// ── Dates ────────────────────────────────────────────────────────────────────

function shift(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function dow(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** The first day of the period `date` is in. */
export function periodStartOf(kind: PeriodKind, date: string): string {
  return kind === 'week' ? mondayOf(date) : `${date.slice(0, 7)}-01`;
}

/** The first day of the period after the one starting `start` (or `n` periods on, `n` may be negative). */
export function periodAfter(kind: PeriodKind, start: string, n = 1): string {
  if (kind === 'week') return shift(start, 7 * n);
  const [y, m] = start.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}-01`;
}

/** The last day of the period starting `start`. For a week that is the Friday — the working week. */
export function periodEnd(kind: PeriodKind, start: string): string {
  return kind === 'week' ? shift(start, 4) : shift(periodAfter('month', start), -1);
}

/** The last calendar day, Sunday included — what "in this period" means for counting tasks. */
export function periodLastDay(kind: PeriodKind, start: string): string {
  return kind === 'week' ? shift(start, 6) : periodEnd('month', start);
}

/** Whether `start` really begins a period of this kind. */
export function isPeriodStart(kind: PeriodKind, start: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return false;
  return kind === 'week' ? dow(start) === 1 : start.endsWith('-01');
}

/**
 * Which period somebody opening the flow most likely means. A week planned
 * from Thursday on is next week's — the habit is a Friday plan for Monday —
 * and a month planned in its last week is next month's. Either way the flow
 * offers both and any other.
 */
export function defaultPeriod(kind: PeriodKind, today: string): string {
  const here = periodStartOf(kind, today);
  if (kind === 'week') return dow(today) >= 4 || dow(today) === 0 ? periodAfter('week', here) : here;
  const daysLeft = Number(periodEnd('month', here).slice(8, 10)) - Number(today.slice(8, 10));
  return daysLeft < 7 ? periodAfter('month', here) : here;
}

/**
 * How far from today a plan may be saved: from the period before this one (a
 * Monday that started without a plan can still have last week looked back
 * on) to a couple of months ahead. Anything wider is a typo, not a plan.
 */
export function periodInRange(kind: PeriodKind, start: string, today: string): boolean {
  const here = periodStartOf(kind, today);
  const earliest = periodAfter(kind, here, -1);
  const latest = periodAfter(kind, here, kind === 'week' ? 8 : 3);
  return start >= earliest && start <= latest;
}

// ── Reading and cleaning ─────────────────────────────────────────────────────

function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '';
}

const ID = /^[A-Za-z0-9]{1,24}$/;

export function cleanPriorities(raw: unknown, newId: () => string): PeriodPriority[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: PeriodPriority[] = [];
  for (const r of list) {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    const title = text(o.title, MAX_PRIORITY_TITLE);
    if (!title) continue;
    const id = typeof o.id === 'string' && ID.test(o.id) && !out.some((p) => p.id === o.id) ? o.id : newId();
    out.push({ id, title, done: o.done === true });
    if (out.length === MAX_PRIORITIES) break;
  }
  return out;
}

function cleanPlan(kind: PeriodKind, raw: unknown): PeriodPlan | null {
  const r = (raw && typeof raw === 'object' ? raw : null) as Record<string, unknown> | null;
  if (!r || typeof r.start !== 'string' || !isPeriodStart(kind, r.start)) return null;
  let n = 0;
  return {
    kind,
    start: r.start,
    // Stored plans always carry ids; this only guards a document edited by hand.
    priorities: cleanPriorities(r.priorities, () => `p${++n}`),
    success: text(r.success, MAX_PERIOD_TEXT),
    wentWell: text(r.wentWell, MAX_PERIOD_TEXT),
    inTheWay: text(r.inTheWay, MAX_PERIOD_TEXT),
    plannedAt: typeof r.plannedAt === 'string' ? r.plannedAt : '',
  };
}

/** The stored plans, newest period first, at most `KEEP_PLANS` of each. Anything malformed is dropped. */
export function cleanPeriodPlans(raw: unknown): PeriodPlans {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const read = (kind: PeriodKind) => {
    const list = (Array.isArray(r[kind]) ? r[kind] as unknown[] : [])
      .map((p) => cleanPlan(kind, p))
      .filter((p): p is PeriodPlan => !!p);
    const byStart = new Map(list.map((p) => [p.start, p]));
    return [...byStart.values()].sort((a, b) => b.start.localeCompare(a.start)).slice(0, KEEP_PLANS);
  };
  return { week: read('week'), month: read('month') };
}

/** `plans` with `plan` in place of whatever was there for its period. */
export function withPlan(plans: PeriodPlans, plan: PeriodPlan): PeriodPlans {
  const list = [plan, ...plans[plan.kind].filter((p) => p.start !== plan.start)]
    .sort((a, b) => b.start.localeCompare(a.start))
    .slice(0, KEEP_PLANS);
  return { ...plans, [plan.kind]: list };
}

export function planFor(plans: PeriodPlans | null | undefined, kind: PeriodKind, start: string): PeriodPlan | null {
  return plans?.[kind].find((p) => p.start === start) ?? null;
}

/** The plan for the period `today` is in. */
export function currentPlan(plans: PeriodPlans | null | undefined, kind: PeriodKind, today: string): PeriodPlan | null {
  return planFor(plans, kind, periodStartOf(kind, today));
}

/**
 * The open priorities of this week, for the daily pop-up. A week with no
 * plan offers nothing — the pop-up says so instead, with a link to plan it.
 */
export function openWeekPriorities(plans: PeriodPlans | null | undefined, today: string): PeriodPriority[] {
  return currentPlan(plans, 'week', today)?.priorities.filter((p) => !p.done) ?? [];
}

/**
 * At most this many of the week's priorities go into the pop-up's suggested
 * 3. The rest are one tap away in their own group. One keeps a week's goal on
 * every day without crowding out the load that is delivering today.
 */
export const MAX_PRIORITIES_IN_SUGGESTED = 1;

/**
 * Where a week priority ranks among the pop-up's suggestions (see
 * SUGGESTION_RANK in dailyPlan.ts): after a delivery or pickup today and the
 * reviews somebody else is waiting on, ahead of an unsigned SA and the rest
 * of the paperwork.
 */
export const WEEK_PRIORITY_RANK = 2.9;

/** Fired to open the guided flow. `detail` is `{ kind, start? }`. */
export const PERIOD_PLAN_OPEN_EVENT = 'ttms:period-plan-open';
/** Fired after a plan or a tick is saved, so an open Today tab and pop-up read the new one. */
export const PERIOD_PLAN_CHANGED_EVENT = 'ttms:period-plan-changed';
/**
 * Fired after a week plan has made tasks for its priorities. Separate from
 * the event above because that one fires when the plan is saved, before any
 * task exists: a pop-up open underneath must read its list again *after*
 * them, or it still thinks the priority has no task and offers a new one —
 * which is how a scheduled priority came out twice (2026-12-08).
 */
export const PERIOD_TASKS_MADE_EVENT = 'ttms:period-tasks-made';

export interface PeriodPlanOpenDetail {
  kind: PeriodKind;
  start?: string;
}

/** "Week of Dec 7" / "December 2026" — the caller passes the date formatter for the week. */
export function periodName(kind: PeriodKind, start: string, formatDay: (iso: string) => string): string {
  if (kind === 'month') {
    const [y, m] = start.split('-').map(Number);
    return `${MONTH_NAMES[m - 1]} ${y}`;
  }
  return `Week of ${formatDay(start)}`;
}

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** How the flow's last step describes a period relative to today. */
export function periodRelation(kind: PeriodKind, start: string, today: string): 'last' | 'this' | 'next' | null {
  const here = periodStartOf(kind, today);
  if (start === here) return 'this';
  if (start === periodAfter(kind, here)) return 'next';
  if (start === periodAfter(kind, here, -1)) return 'last';
  return null;
}
