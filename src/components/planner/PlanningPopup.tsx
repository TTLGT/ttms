'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  AlertCircle, ArrowLeft, Building2, CalendarClock, CalendarDays, CalendarPlus, Check, ChevronDown, Clock, Coffee, Copy,
  Flag, GraduationCap, History, Inbox, ListChecks, Pencil, Plus, Sparkles, Sun, Target, Truck, X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { createMyTask, listMyTasks, rescheduleMyTask, saveMyTodayPicks, updateMyTask } from '@/lib/personalTasks';
import { getMyPlanningDay, scheduleMyPlanning } from '@/lib/planning';
import { answerDayPlan, answerDayPlanWithGame, cachedDayPlan, getDayPlan, getPlanSuggestions, shareDayPlan, type DayPlanReply } from '@/lib/dailyPlan';
import { recordTour, tourSeen } from '@/lib/planner';
import { useDateFormatters } from '@/lib/useDateFormatters';
import { useReminderEmails } from '@/lib/appSettings';
import { useTaskDirectory } from '@/lib/taskContacts';
import TaskEditor from '@/components/tasks/TaskEditor';
import { TaskDirectoryProvider } from '@/components/tasks/TaskContacts';
import PlannerTour, { POPUP_TOUR } from './PlannerTour';
import { SalesTargetsCard, TargetSteppers } from './SalesTargets';
import { setTodayTargets, useMySalesDay } from '@/lib/salesDay';
import type { SalesTargets } from '@/types/salesDay';
import { Bi } from '@/components/spanish/Es';
import {
  DEFAULT_BOARD_COLUMNS, DEFAULT_TASK_REMINDER_SETTINGS, MAX_TASK_TITLE, formatTime, isOverdue, occursOn, outcomeOf, timeRange,
  type BoardColumn, type ColorLabels, type PersonalTask, type PersonalTaskInput, type TaskOutcome, type TaskReminderSettings,
} from '@/types/task';
import { MAX_TODAY_PICKS, canPickForToday, picksIn, tasksForToday } from '@/types/planner';
import {
  MORNING_ASK_UNTIL, PLANNING_CHANGED_EVENT, PLANNING_COPY, PLANNING_DEFAULT_DURATION, PLANNING_DEFAULT_TIME,
  addMinutes, freeStarts, officeNowTime, shiftQuarterHours, type DayItem, type PlanningDay,
} from '@/types/planning';
import { nextWorkingDay } from '@/types/dayPlan';
import { dayOf, levelFor, levelTitle, type GameState } from '@/types/taskGame';
import {
  AFTERNOON_FROM, COMING_UP_DAYS, DAILY_PLAN_CHANGED_EVENT, DAILY_PLAN_OPEN_EVENT, FOCUS_PLACEMENT_KEY, MAX_COMING_UP, PLAN_HANDLING_LABEL,
  PLAN_ITEM_LENGTHS, PLAN_ITEM_MINUTES, PLAN_NOW_PARAM, SUGGESTION_GROUPS, SUGGESTION_GROUP_LABEL, TODAYS_THREE_TAIL, TODAYS_THREE_WHY,
  closeDayAt, copyForToday, dayBoundGroups, handlingsFor, mayMoveDayBound, minusMinutes, nextSnoozeMinutes, offersAddToday, overPlanning,
  planRoleOf, planSituation, popupMode, questionsFor, recentDays, roleSuggestionId, sameTitleTask, stepsLine, titleKey,
  type DayBoundGroup, type FocusPlacement, type PlanHandling, type PlanSuggestion, type PopupMode, type SuggestionGroup,
} from '@/types/dailyPlan';
import {
  EMPTY_PERIOD_PLANS, MAX_PRIORITIES_IN_SUGGESTED, PERIOD_PLAN_CHANGED_EVENT, PERIOD_PLAN_OPEN_EVENT, PERIOD_TASKS_MADE_EVENT, WEEK_PRIORITY_RANK,
  currentPlan, openWeekPriorities, periodAfter, periodStartOf, type PeriodPlanOpenDetail, type PeriodPlans,
} from '@/types/periodPlan';

/**
 * The planning pop-up — step 2 of the Planner redesign. See
 * src/types/dailyPlan.ts for when it opens and why it is hard to put off.
 *
 * Mounted once in the dashboard layout, for people on the new Planner only
 * (everybody else keeps the old planning card — never both). It draws:
 *
 *  - **the plan**: a suggested 3 from the person's own list and from what is
 *    waiting on them in TTMS, the groups those came from, and a box for
 *    anything else. "Plan these" gives each a time around their meetings;
 *    "Plan my whole day" asks a few questions first. The last step shares the
 *    day's plan with their manager — or not, on their own choice.
 *  - **the bar** across the top of every page while it is snoozed, with the
 *    countdown, and after "Just one thing" until Today's 3 has three.
 *  - **closing the day**, from a quarter hour before the end of their shift:
 *    tick what got done, move the rest, and a short receipt.
 *
 * Everything it saves is an ordinary save through /api/me/tasks — a picked
 * suggestion becomes a task the person can edit or delete like any other —
 * and nothing it reads is anybody else's.
 */

/** Wait this long after a page load before opening, so it does not land on a page still drawing. */
const SHOW_AFTER_MS = 2500;
/** How often to look again while somebody is typing in a form. */
const TYPING_RETRY_MS = 5000;

/** Somebody halfway through typing into a form is not interrupted. */
function typing(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

export default function PlanningPopup() {
  const pathname = usePathname();
  const [reply, setReply] = useState<DayPlanReply | null>(null);
  const [mode, setMode] = useState<PopupMode>(null);
  /** Opened on purpose (the bar, the 10:00 link): it can be closed, and offers no snooze. */
  const [onDemand, setOnDemand] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const openTimer = useRef<number | null>(null);

  const clearOpenTimer = () => {
    if (openTimer.current) window.clearTimeout(openTimer.current);
    openTimer.current = null;
  };

  /** Decide from an answer what to show, and when. */
  const evaluate = useCallback((r: DayPlanReply, delay = SHOW_AFTER_MS) => {
    setReply(r);
    clearOpenTimer();
    const want = popupMode(r.state, r.shift, r.picks, officeNowTime(), Date.now());
    if (!want) return;
    const tryOpen = () => {
      if (typing()) { openTimer.current = window.setTimeout(tryOpen, TYPING_RETRY_MS); return; }
      openTimer.current = null;
      setOnDemand(false);
      setMode(want);
    };
    openTimer.current = window.setTimeout(tryOpen, delay);
  }, []);

  const load = useCallback(async () => {
    try { evaluate(await getDayPlan()); } catch { /* a pop-up that cannot load is one nobody misses */ }
  }, [evaluate]);

  // Once per full page load: a settled day is answered from this browser's
  // copy and costs nothing; anything else asks the server.
  useEffect(() => {
    const cached = cachedDayPlan();
    const settled = cached && (cached.state.status === 'off' || !!cached.state.closedAt || !cached.shift
      || cached.state.status === 'planned');
    if (cached && settled) evaluate(cached);
    else void load();
    return clearOpenTimer;
  }, [evaluate, load]);

  const snoozedUntil = reply?.state.status === 'snoozed' ? reply.state.snoozedUntil : null;

  // The clock the bar counts down on, and what moves a snooze or a planned
  // day on to its next step without a reload. Every second only while the
  // countdown is on screen; otherwise twice a minute is plenty for the
  // close-of-day time. This sits in the layout over every page, and a tick a
  // second for everybody all day kept interrupting page changes — the
  // Planner's tabs stopped switching (2026-11-30).
  const counting = !!snoozedUntil && !mode;
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), counting ? 1000 : 30_000);
    return () => window.clearInterval(id);
  }, [counting]);
  // Once per page: the close-of-day time arriving asks the server again (the
  // day may have been closed in another tab) rather than every second after.
  const closeAsked = useRef(false);
  useEffect(() => {
    if (!reply || mode || openTimer.current) return;
    // A snooze running out opens it again.
    if (snoozedUntil && now >= snoozedUntil) { evaluate(reply, 0); return; }
    if (closeAsked.current || !reply.shift || reply.state.status === 'off' || reply.state.closedAt) return;
    if (officeNowTime(now) >= closeDayAt(reply.shift)) { closeAsked.current = true; void load(); }
  }, [now, reply, mode, snoozedUntil, evaluate, load]);

  // Opened on purpose: the bar's button, or `?plan=1` from the 10:00 line.
  const openNow = useCallback(async () => {
    clearOpenTimer();
    let r = reply;
    if (!r) { try { r = await getDayPlan(); setReply(r); } catch { return; } }
    // Asked for on purpose (Today's "Plan my day", the bar, the 10:00 link):
    // opened even on a day with no shift on record. The shift only decides
    // when it opens by itself; saving a plan never needed one.
    setOnDemand(true);
    setMode('plan');
  }, [reply]);

  useEffect(() => {
    const onOpen = () => { void openNow(); };
    window.addEventListener(DAILY_PLAN_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(DAILY_PLAN_OPEN_EVENT, onOpen);
  }, [openNow]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get(PLAN_NOW_PARAM) !== '1') return;
    params.delete(PLAN_NOW_PARAM);
    const rest = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`);
    void openNow();
  }, [pathname, openNow]);

  const finished = (r: DayPlanReply) => {
    setMode(null);
    setReply(r);
    window.dispatchEvent(new Event(DAILY_PLAN_CHANGED_EVENT));
  };

  if (!reply) return null;
  const { state } = reply;

  // The bars, when nothing is open over the page.
  if (!mode) {
    if (state.status === 'snoozed' && snoozedUntil && now < snoozedUntil) {
      const left = Math.max(0, Math.ceil((snoozedUntil - now) / 1000));
      return (
        <TopBar tone="orange">
          <CalendarClock size={16} className="shrink-0" />
          <span className="font-semibold"><Bi>Plan your day · about 1 minute</Bi></span>
          <span className="tabular-nums opacity-90">· back in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>
          <span className="flex-1" />
          <button type="button" onClick={() => void openNow()} data-es
            className="rounded-md bg-[#3b2400] px-3 py-1 text-xs font-bold text-white hover:opacity-90">
            Plan now
          </button>
        </TopBar>
      );
    }
    if (state.status === 'one' && reply.picks < MAX_TODAY_PICKS && reply.shift) {
      return (
        <TopBar tone="amber">
          <ListChecks size={16} className="shrink-0" />
          <span className="font-semibold">{reply.picks || 1} of {MAX_TODAY_PICKS} planned · add the rest on Today</span>
          <span className="flex-1" />
          <button type="button" onClick={() => void openNow()} data-es
            className="rounded-md bg-amber-800 px-3 py-1 text-xs font-bold text-white hover:opacity-90">
            Finish my plan
          </button>
        </TopBar>
      );
    }
    return null;
  }

  if (mode === 'close') {
    return (
      <CloseDay
        today={reply.today}
        onDone={(s) => { if (s) finished({ ...reply, state: s }); else setMode(null); }}
      />
    );
  }

  return (
    <PlanDay
      reply={reply}
      onDemand={onDemand || state.status === 'one'}
      onClose={() => setMode(null)}
      onSnooze={async () => {
        try {
          const s = await answerDayPlan('snooze');
          setReply({ ...reply, state: s });
          setMode(null);
        } catch { setMode(null); }
      }}
      onOff={async () => {
        try { finished({ ...reply, state: await answerDayPlan('off') }); } catch { setMode(null); }
      }}
      onPlanned={(s, picks) => finished({ ...reply, state: s, picks })}
    />
  );
}

/** Open the guided week or month plan (PeriodPlanFlow, mounted in the dashboard layout). */
function openPeriod(kind: 'week' | 'month', start: string) {
  window.dispatchEvent(new CustomEvent<PeriodPlanOpenDetail>(PERIOD_PLAN_OPEN_EVENT, { detail: { kind, start } }));
}

function TopBar({ tone, children }: { tone: 'orange' | 'amber'; children: React.ReactNode }) {
  return (
    <div role="status"
      className={`fixed inset-x-0 top-0 z-[45] flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm shadow-md ${
        tone === 'orange' ? 'bg-amber-500 text-[#3b2400]' : 'bg-amber-100 text-amber-900'
      }`}>
      {children}
    </div>
  );
}

// ── Planning the day ─────────────────────────────────────────────────────────

/** One thing that can go in the plan: a task already on the list, a suggestion, or something typed. */
interface Choice {
  key: string;
  title: string;
  why: string;
  task: PersonalTask | null;
  suggestion: PlanSuggestion | null;
  /** Lower comes first in the suggested 3. */
  score: number;
}

type Step = 'pick' | 'think' | 'targets' | 'times' | 'share' | 'done' | 'off';

const GROUP_ICON: Record<SuggestionGroup, typeof Truck> = { queues: Inbox, loads: Truck, clients: Building2, learning: GraduationCap };

/**
 * A task from the list, saying where it already is — booked today at a time,
 * left open on an earlier day, planned for a later one — and how far its
 * steps have got, so nobody picks it without knowing what it is.
 */
function choiceFromTask(t: PersonalTask, today: string, day: (d: string) => string): Choice {
  const late = isOverdue(t, today);
  const urgent = t.priority === 'high';
  const where = planSituation(t, today);
  const when = where === 'today' ? (t.time ? `Today ${timeRange(t)}` : 'Today, no set time')
    : where === 'earlier' ? `Left open on ${day(t.date!)}`
      : where === 'later' ? `Planned for ${day(t.date!)}`
        : t.dueDate ? `Due ${day(t.dueDate)}` : 'No day yet';
  return {
    key: `t:${t.id}`,
    title: t.title,
    why: [late ? 'Late' : urgent ? 'Urgent' : '', when, stepsLine(t)].filter(Boolean).join(' · '),
    task: t,
    suggestion: null,
    // Late and urgent work comes before most of what TTMS finds; an ordinary
    // task for today sits between a load moving today and the paperwork; one
    // planned for another day comes after all of it.
    score: late ? 0.5 : urgent ? 1.5 : where === 'later' ? 7 : 3.5,
  };
}

/** What each choice does, in a line, under the chips. */
function handlingHint(h: PlanHandling, t: PersonalTask, day: (d: string) => string): string {
  const on = t.date ? day(t.date) : '';
  switch (h) {
    case 'keep': return '';
    case 'reschedule': return `Stays on ${on} marked Rescheduled. Today’s copy carries its steps and how far they got.`;
    case 'move': return on ? `Moves from ${on} to today, steps and all.` : 'Gets today as its day.';
    case 'copySteps': return `A new task for today with the same steps, unticked. The original stays${on ? ` on ${on}` : ''}.`;
    case 'copyBare': return `A new task for today${t.steps.length ? ' without the steps' : ''}. The original stays${on ? ` on ${on}` : ''}.`;
  }
}

function plusDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function choiceFromSuggestion(s: PlanSuggestion): Choice {
  return { key: `s:${s.id}`, title: s.title, why: s.why, task: null, suggestion: s, score: s.rank };
}

function PlanDay({ reply, onDemand, onClose, onSnooze, onOff, onPlanned }: {
  reply: DayPlanReply;
  onDemand: boolean;
  onClose: () => void;
  onSnooze: () => void;
  onOff: () => void;
  onPlanned: (state: DayPlanReply['state'], picks: number) => void;
}) {
  const { profile, can } = useAuth();
  // Broker is derived, never stored: no role set means broker (see isBroker()).
  const roleFlags = {
    isDispatcher: profile?.isDispatcher, isFinance: profile?.isFinance, isHr: profile?.isHr,
    isSalesManager: profile?.isSalesManager, isAdmin: profile?.isAdmin, isIntern: profile?.isIntern,
    broker: can('orders.view'),
  };
  const planRole = planRoleOf(roleFlags);
  const { formatCalendarDate } = useDateFormatters();
  const today = reply.today;
  const [step, setStep] = useState<Step>('pick');
  const [tasks, setTasks] = useState<PersonalTask[] | null>(null);
  const [suggestions, setSuggestions] = useState<PlanSuggestion[] | null>(null);
  const [day, setDay] = useState<PlanningDay | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  /**
   * Picked once Today's 3 is full: planned for today and given a time like
   * the 3, but not one of them. Today's 3 stays three — the point of it is
   * choosing — and the rest of the day still gets planned here.
   */
  const [also, setAlso] = useState<string[]>([]);
  const [own, setOwn] = useState<Choice[]>([]);
  /**
   * Added on the whole-day questions. A chip there is one of TTMS's own
   * suggestions and keeps it — the load it links and the kind game mode
   * counts — exactly as picking it on the first step does. Until 2026-12-01
   * only the title was kept, so the task lost its load and its bonus.
   */
  const [extras, setExtras] = useState<{ title: string; suggestion: PlanSuggestion | null }[]>([]);
  /** Week and month priorities (src/types/periodPlan.ts), read with the list. */
  const [plans, setPlans] = useState<PeriodPlans>(EMPTY_PERIOD_PLANS);
  /** The rest of what TTMS found, folded so the first screen is short (2026-12-01). */
  const [showMore, setShowMore] = useState<boolean | null>(null);
  /** Each item's length in minutes on the times step; absent means its own or PLAN_ITEM_MINUTES. */
  const [lengths, setLengths] = useState<Record<string, number>>({});
  /** Times the person chose themselves (null: no set time). Kept when the rest are placed again. */
  const [pinned, setPinned] = useState<Record<string, string | null>>({});
  const [focus, setFocus] = useState<FocusPlacement>('first');
  useEffect(() => {
    try { if (window.localStorage.getItem(FOCUS_PLACEMENT_KEY) === 'afternoon') setFocus('afternoon'); } catch { /* first free time it is */ }
  }, []);
  const [full, setFull] = useState(false);
  const [one, setOne] = useState(false);
  const [times, setTimes] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [shared, setShared] = useState(false);
  const [touring, setTouring] = useState(false);
  const toured = useRef(false);
  // Today's targets, for people who sell: set in the whole-day plan, saved
  // with it, and for today only — the standing ones are their team lead's.
  const { day: salesDay } = useMySalesDay();
  const [targets, setTargets] = useState<SalesTargets | null>(null);
  useEffect(() => { if (salesDay && !targets) setTargets(salesDay.targets); }, [salesDay, targets]);

  // What the full editor needs to draw the person's own choices.
  const [meta, setMeta] = useState<{ columns: BoardColumn[]; colorLabels: ColorLabels; settings: TaskReminderSettings; playing: boolean }>({
    columns: DEFAULT_BOARD_COLUMNS, colorLabels: {}, settings: DEFAULT_TASK_REMINDER_SETTINGS, playing: false,
  });
  /** The full editor over the pop-up: a new task or event, or one on the list. */
  const [editing, setEditing] = useState<{ task: PersonalTask | null; initial?: PersonalTaskInput } | null>(null);
  const emailsAllowed = useReminderEmails();
  const { people } = useTaskDirectory(!!editing);
  /** Saved something straight away (a close, an edit, a new item): the page underneath reads its list again on the way out. */
  const changed = useRef(false);
  /** Closed from the pick step on this visit, so they can be undone before they drop out of sight. */
  const [closedHere, setClosedHere] = useState<{ task: PersonalTask; outcome: 'done' | 'notdone' }[]>([]);
  const [note, setNote] = useState('');

  // Everything it needs, read once when it opens.
  useEffect(() => {
    let live = true;
    listMyTasks().then((d) => {
      if (!live) return;
      setTasks(d.tasks);
      setPlans(d.periodPlans);
      setMeta({ columns: d.columns, colorLabels: d.colorLabels, settings: d.settings, playing: !!d.game?.enabled });
      // Anything already in Today's 3 starts picked.
      setPicked(picksIn(d.tasks, d.todayPicks, today).filter((t) => t.status !== 'done').map((t) => `t:${t.id}`));
    }).catch(() => { if (live) setTasks([]); });
    getPlanSuggestions().then((s) => { if (live) setSuggestions(s); }).catch(() => { if (live) setSuggestions([]); });
    getMyPlanningDay(today).then((d) => { if (live) setDay(d); }).catch(() => { /* times fall back to none */ });
    // The week planned from the line below, over this pop-up: its priorities join the plan.
    const onPlans = (e: Event) => { const p = (e as CustomEvent<PeriodPlans>).detail; if (live && p) setPlans(p); };
    window.addEventListener(PERIOD_PLAN_CHANGED_EVENT, onPlans);
    // ...and the tasks it made for them, so those priorities are not offered
    // again as new tasks. The picks so far are kept: they name tasks by id.
    const onMade = () => {
      listMyTasks().then((d) => { if (live) { setTasks(d.tasks); setPlans(d.periodPlans); } }).catch(() => { /* keeps the list it has */ });
    };
    window.addEventListener(PERIOD_TASKS_MADE_EVENT, onMade);
    return () => {
      live = false;
      window.removeEventListener(PERIOD_PLAN_CHANGED_EVENT, onPlans);
      window.removeEventListener(PERIOD_TASKS_MADE_EVENT, onMade);
    };
  }, [today]);

  // The tour, the first time the pick step is on screen with something on it.
  useEffect(() => {
    if (step !== 'pick' || toured.current || !profile || !tasks || !suggestions) return;
    toured.current = true;
    if (!tourSeen(profile.preferences?.toursSeen, 'popup')) setTouring(true);
  }, [step, profile, tasks, suggestions]);

  /** What planning each picked task for today does to it; absent means the first offered. */
  const [handling, setHandling] = useState<Record<string, PlanHandling>>({});
  /** Tasks brought in from Coming up or by typing their name. */
  const [pulled, setPulled] = useState<string[]>([]);
  /** A typed title already on the list, waiting on "Use that one" or "Add a new one". */
  const [match, setMatch] = useState<{ title: string; task: PersonalTask } | null>(null);
  const [groupBusy, setGroupBusy] = useState<string | null>(null);

  // The same task on different days ("Review my plan for today", "Plan for
  // tomorrow"): each copy is for its own day, so an old open one is closed
  // as Done or Not done on its card rather than offered for today.
  const dayGroups = useMemo(() => (tasks ? dayBoundGroups(tasks, today) : []), [tasks, today]);
  const inGroups = useMemo(() => new Set(dayGroups.flatMap((g) => g.ids)), [dayGroups]);
  const earlierInGroups = useMemo(() => new Set(dayGroups.flatMap((g) => g.earlier.map((t) => t.id))), [dayGroups]);
  const nowTime = officeNowTime();
  const groupCards = dayGroups.filter((g) => g.earlier.length > 0
    || (g.planning !== null && offersAddToday(g, nowTime, MORNING_ASK_UNTIL)));

  const mine = useMemo(
    () => (tasks
      ? tasksForToday(tasks, today).filter(canPickForToday).filter((t) => !earlierInGroups.has(t.id))
        .map((t) => choiceFromTask(t, today, formatCalendarDate))
      : []),
    [tasks, today, earlierInGroups, formatCalendarDate],
  );
  const onToday = mine.filter((c) => c.task && planSituation(c.task, today) === 'today');
  const lateOrDue = mine.filter((c) => !onToday.includes(c));

  // Open tasks planned for the next two weeks, folded away: anything here can
  // be brought forward to today (or copied), which is what "move it" means.
  const later = useMemo(() => {
    if (!tasks) return [];
    const until = plusDays(today, COMING_UP_DAYS);
    const shown = new Set(mine.map((c) => c.key));
    return tasks
      .filter((t) => canPickForToday(t) && !!t.date && t.date > today && t.date <= until
        && !inGroups.has(t.id) && !shown.has(`t:${t.id}`))
      .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || (a.time ?? '99').localeCompare(b.time ?? '99'))
      .slice(0, MAX_COMING_UP)
      .map((t) => choiceFromTask(t, today, formatCalendarDate));
  }, [tasks, today, mine, inGroups, formatCalendarDate]);

  // A suggestion for a load already on one of their open tasks is on their list already.
  const found = useMemo(() => {
    if (!suggestions) return [];
    const onList = new Set((tasks ?? []).filter((t) => t.status !== 'done' && !t.archived).flatMap((t) => t.orders.map((o) => o.id)));
    return suggestions.filter((s) => !s.order || !onList.has(s.order.id)).map(choiceFromSuggestion);
  }, [suggestions, tasks]);

  // This week's priorities, each one tap from a task for today. One already
  // on the list as an open task (the same title) is not offered: that task is
  // the priority's work, wherever it sits. On today it is in "mine"; left on
  // an earlier day it is in "mine" as late; on a later day it is where the
  // week plan put it, under Coming up, and can be brought forward from there.
  // Until 2026-12-08 only a task dated today counted, so a priority the week
  // plan had put on Wednesday was offered on Tuesday as a new task, and
  // picking it made a second one. An event counts only on today — a past
  // meeting of the same name says nothing about this week's work.
  const weekPlanned = !!currentPlan(plans, 'week', today);
  const weekChoices = useMemo(() => {
    const onList = new Set((tasks ?? [])
      .filter((t) => !t.archived && (t.kind === 'event' ? t.date === today : t.status !== 'done'))
      .map((t) => titleKey(t.title)));
    return openWeekPriorities(plans, today)
      .filter((p) => !onList.has(titleKey(p.title)))
      .map((p, i): Choice => ({
        key: `w:${p.id}`, title: p.title, why: `This week’s priority ${i + 1}`, task: null, suggestion: null, score: WEEK_PRIORITY_RANK + i / 100,
      }));
  }, [plans, tasks, today]);

  const all = useMemo(() => {
    const map = new Map<string, Choice>();
    for (const c of [...mine, ...later, ...found, ...weekChoices, ...own]) map.set(c.key, c);
    // A pick from Today's 3 that is not due today, or a task brought in by
    // name, still has to be drawn.
    for (const t of tasks ?? []) {
      const key = `t:${t.id}`;
      if ((picked.includes(key) || also.includes(key) || pulled.includes(t.id)) && !map.has(key)) map.set(key, choiceFromTask(t, today, formatCalendarDate));
    }
    return map;
  }, [mine, later, found, weekChoices, own, tasks, picked, also, pulled, today, formatCalendarDate]);
  const pulledChoices = pulled.map((id) => all.get(`t:${id}`)).filter((c): c is Choice => !!c && !mine.includes(c) && !later.includes(c));

  // A planning slot ("Review my plan for today") is how the day is planned,
  // not one of the three things that matter most in it.
  // At most one of the week's priorities, so the week's goal is in every
  // day's 3 without pushing out the load that is delivering today.
  const suggested = useMemo(
    () => [...mine.filter((c) => !c.task?.planning), ...found, ...weekChoices.slice(0, MAX_PRIORITIES_IN_SUGGESTED)]
      .sort((a, b) => a.score - b.score).slice(0, MAX_TODAY_PICKS),
    [mine, found, weekChoices],
  );
  // How the last few working days went, from the list itself (2026-12-01).
  const past = useMemo(() => (tasks ? recentDays(tasks, today) : []), [tasks, today]);
  const lastDay = past[0] ?? null;
  const overPlanned = useMemo(() => overPlanning(past), [past]);

  /** Everything going on today's schedule: Today's 3 first, then the rest. */
  const planned = [...picked, ...also];

  /** A tap picks it for Today's 3 while there is room, and for the rest of the day after that; a second tap takes it out. */
  const toggle = (key: string) => {
    if (picked.includes(key)) { setPicked((p) => p.filter((k) => k !== key)); return; }
    if (also.includes(key)) { setAlso((a) => a.filter((k) => k !== key)); return; }
    if (picked.length < MAX_TODAY_PICKS) setPicked((p) => [...p, key]);
    else setAlso((a) => [...a, key]);
  };
  /** Into the plan, wherever there is room: Today's 3, else the rest of the day. */
  const plan = (key: string) => {
    if (picked.includes(key) || also.includes(key)) return;
    if (picked.length < MAX_TODAY_PICKS) setPicked((p) => [...p, key]);
    else setAlso((a) => [...a, key]);
  };

  /** What planning this pick does to its task: the person's choice, or the first offered. */
  const howOf = (key: string): PlanHandling => {
    const t = all.get(key)?.task;
    if (!t) return 'keep';
    const offered = handlingsFor(planSituation(t, today), t.steps.length > 0);
    const chosen = handling[key];
    return chosen && offered.includes(chosen) ? chosen : offered[0];
  };

  const replaceTask = (t: PersonalTask, extra?: PersonalTask | null) => setTasks((list) => {
    const rest = (list ?? []).map((x) => (x.id === t.id ? t : x));
    return extra && !rest.some((x) => x.id === extra.id) ? [...rest, extra] : rest;
  });

  /** Done or Not done on an old copy, closed on its own day. A repeating one makes its next copy as usual. */
  const closeCopy = async (t: PersonalTask, outcome: Extract<TaskOutcome, 'done' | 'notdone'>) => {
    setGroupBusy(t.id); setError('');
    try {
      const r = await updateMyTask(t.id, { status: 'done', outcome });
      changed.current = true;
      replaceTask(r.task, r.next);
      setPicked((p) => p.filter((k) => k !== `t:${t.id}`));
      setAlso((a) => a.filter((k) => k !== `t:${t.id}`));
      if (!inGroups.has(t.id)) setClosedHere((c) => [...c.filter((x) => x.task.id !== t.id), { task: t, outcome }]);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save that.'); }
    finally { setGroupBusy(null); }
  };

  /**
   * The monthly planning slot left open on an earlier day of this month
   * (`mayMoveDayBound()`): carried to today through the reschedule route, so
   * its own day keeps it marked Rescheduled and the planning card follows the
   * copy. No time — today's free slots are the pop-up's to hand out.
   */
  const copyToToday = async (t: PersonalTask) => {
    setGroupBusy(t.id); setError('');
    try {
      const r = await rescheduleMyTask(t.id, { date: today, time: null });
      changed.current = true;
      replaceTask(r.task, r.copy);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not move that.'); }
    finally { setGroupBusy(null); }
  };

  /** Undo a close made here: open again, on its own day, as it was. */
  const reopen = async (t: PersonalTask) => {
    setGroupBusy(t.id); setError('');
    try {
      const r = await updateMyTask(t.id, { status: 'todo' });
      changed.current = true;
      replaceTask(r.task);
      setClosedHere((c) => c.filter((x) => x.task.id !== t.id));
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not open it again.'); }
    finally { setGroupBusy(null); }
  };

  /**
   * The full editor's save. A new item is saved at once, like anywhere else;
   * a task for today (or with no day) then joins the plan, and an event is
   * added to the day so the times step plans around it. Something dated
   * another day is simply on the list for that day.
   */
  const saveEdited = async (input: PersonalTaskInput) => {
    if (!editing) return;
    setError(''); setNote('');
    if (editing.task) {
      const r = await updateMyTask(editing.task.id, input);
      changed.current = true;
      replaceTask(r.task, r.next);
      setEditing(null);
      return;
    }
    const { task: made } = await createMyTask(input);
    changed.current = true;
    setTasks((list) => [...(list ?? []), made]);
    setEditing(null);
    if (made.kind === 'event') {
      getMyPlanningDay(today).then(setDay).catch(() => { /* the times step plans without it */ });
      setNote(made.date && made.date !== today
        ? `${made.title} is on your calendar for ${formatCalendarDate(made.date)}.`
        : `${made.title} is on your day. The times in your plan go around it.`);
    } else if (!made.date || made.date <= today) {
      setPulled((p) => [...p, made.id]);
      plan(`t:${made.id}`);
    } else {
      setNote(`${made.title} is planned for ${formatCalendarDate(made.date)}.`);
    }
  };

  /**
   * "Add one for today". A planning slot goes through the planning card's own
   * route, so it is the card's slot — pointer, reminder, steps and all — and
   * the card stops asking. Anything else is a fresh copy of the newest one.
   */
  const addTodayCopy = async (g: DayBoundGroup) => {
    setGroupBusy(g.key); setError('');
    try {
      if (g.planning) {
        const kind = g.planning;
        const minutes = PLANNING_DEFAULT_DURATION[kind];
        const now = officeNowTime();
        const free = day?.shift ? freeStarts(day, minutes, now) : [];
        // The morning review as soon as there is room; tomorrow's plan just
        // before the day ends, the way the planning card places it.
        const time = kind === 'evening'
          ? (day?.shift ? free.filter((f) => f <= minusMinutes(day.shift!.end, minutes)).pop() : null) ?? free[free.length - 1]
          : free[0] ?? (PLANNING_DEFAULT_TIME[kind] > now ? PLANNING_DEFAULT_TIME[kind] : undefined);
        if (!time) { setError(`No free time is left today for ${PLANNING_COPY[kind].label.toLowerCase()}.`); return; }
        const status = await scheduleMyPlanning({ kind, time, minutes, repeat: false });
        window.dispatchEvent(new Event(PLANNING_CHANGED_EVENT));
        const d = await listMyTasks();
        setTasks(d.tasks);
        if (status.scheduled?.date && status.scheduled.date !== today) {
          setError(`Your ${PLANNING_COPY[kind].label.toLowerCase()} is already on ${formatCalendarDate(status.scheduled.date)}. Move it on the Calendar to have it today.`);
        }
      } else {
        const newest = [...g.earlier, ...(tasks ?? []).filter((t) => g.ids.includes(t.id))]
          .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))[0];
        if (!newest) return;
        const made = await createMyTask(copyForToday(newest, today, true));
        setTasks((list) => [...(list ?? []), made.task]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add it.');
    } finally {
      setGroupBusy(null);
    }
  };

  /** Bring a task already on the list into the plan, by name or from Coming up. */
  const bringIn = (t: PersonalTask) => {
    setMatch(null);
    setPulled((p) => (p.includes(t.id) ? p : [...p, t.id]));
    plan(`t:${t.id}`);
  };

  const addOwn = (title: string, anyway = false) => {
    const t = title.trim().slice(0, MAX_TASK_TITLE);
    if (!t) return;
    // Typed the name of something already on the list: offer that one first,
    // so planning it does not leave two of the same task.
    const existing = !anyway && tasks ? sameTitleTask(tasks, t, today) : null;
    if (existing) { setMatch({ title: t, task: existing }); return; }
    setMatch(null);
    const key = `o:${own.length + 1}:${t}`;
    setOwn((o) => [...o, { key, title: t, why: 'Added by you', task: null, suggestion: null, score: 9 }]);
    plan(key);
  };

  /** How long an item gets: what the person chose, else the length it already has, else half an hour. */
  const lengthOf = (key: string, chosen: Record<string, number> = lengths): number => {
    if (chosen[key]) return chosen[key];
    const t = all.get(key)?.task;
    if (t?.time && t.endTime && t.endTime > t.time) {
      const [h1, m1] = t.time.split(':').map(Number);
      const [h2, m2] = t.endTime.split(':').map(Number);
      return (h2 * 60 + m2) - (h1 * 60 + m1);
    }
    return PLAN_ITEM_MINUTES;
  };

  /**
   * Times for the plan. One already booked today keeps its time, and one the
   * person picked a time for keeps that; the rest go in the next free stretch
   * long enough for them — Today's 3 first, from the afternoon when that is
   * how the person likes to work (`focus`), then the rest from now.
   */
  const placeTimes = (
    keys: string[],
    opts: { lengths?: Record<string, number>; pinned?: Record<string, string | null>; focus?: FocusPlacement } = {},
  ) => {
    const len = opts.lengths ?? lengths;
    const pins = opts.pinned ?? pinned;
    const where = opts.focus ?? focus;
    const next: Record<string, string | null> = {};
    const items: DayItem[] = [...(day?.items ?? [])];
    const nowTime = officeNowTime();
    const block = (key: string, time: string) => items.push({
      id: key, title: all.get(key)?.title ?? '', kind: 'task', time, endTime: addMinutes(time, lengthOf(key, len)), series: false, planning: false,
    });
    const rest: string[] = [];
    for (const key of keys) {
      const c = all.get(key);
      if (c?.task?.time && c.task.date === today && howOf(key) === 'keep') { next[key] = c.task.time; continue; }
      if (key in pins) { next[key] = pins[key]; if (pins[key]) block(key, pins[key]!); continue; }
      rest.push(key);
    }
    // `freeStarts` skips anything at or before `notBefore`, so a minute before the afternoon starts it.
    const afternoon = minusMinutes(AFTERNOON_FROM, 1);
    for (const key of rest) {
      const minutes = lengthOf(key, len);
      const late = where === 'afternoon' && picked.includes(key) && nowTime < afternoon;
      const free = day
        ? (late ? freeStarts({ ...day, items }, minutes, afternoon)[0] : undefined) ?? freeStarts({ ...day, items }, minutes, nowTime)[0] ?? null
        : null;
      next[key] = free;
      if (free) block(key, free);
    }
    setTimes(next);
  };

  const goTimes = (keys = planned) => { setPinned({}); placeTimes(keys, { pinned: {} }); setStep('times'); };

  /** Save the plan: tasks made or moved to today with their times, Today's 3, then the day's answer. */
  const save = async (share: boolean) => {
    setBusy(true);
    setError('');
    try {
      const ids: string[] = [];
      for (const key of planned) {
        const c = all.get(key);
        if (!c) continue;
        // Saved on an earlier try that then failed further on: a second
        // reschedule or copy would be refused, or make a second copy.
        const already = savedKeys.current[key];
        if (already) { ids.push(already); continue; }
        const time = times[key] ?? null;
        const slot = { time, endTime: time ? addMinutes(time, lengthOf(key)) : null };
        const how = howOf(key);
        if (c.task && how === 'reschedule') {
          // Closed on its own day as Rescheduled; the copy carries on today
          // with its steps and their progress (the reschedule route).
          const r = await rescheduleMyTask(c.task.id, { date: today, time });
          ids.push(r.copy.id);
        } else if (c.task && (how === 'copySteps' || how === 'copyBare')) {
          const made = await createMyTask({ ...copyForToday(c.task, today, how === 'copySteps'), ...slot });
          ids.push(made.task.id);
        } else if (c.task) {
          const t = c.task;
          const keepTime = t.time && t.date === today && t.time === time && lengthOf(key) === lengthOf(key, {});
          const patch = {
            ...(t.date !== today ? { date: today } : {}),
            ...(!keepTime ? slot : {}),
          };
          if (Object.keys(patch).length) {
            // A repeating task's copy moved for today only — its pattern stays.
            await updateMyTask(t.id, patch, t.repeat !== 'none' ? 'this' : undefined);
          }
          ids.push(t.id);
        } else {
          const made = await createMyTask({
            kind: 'task', title: c.title, date: today, ...slot,
            ...(c.suggestion?.order ? { orders: [c.suggestion.order] } : {}),
            // Marked with its kind, so it counts for game mode's role missions (G2).
            ...(c.suggestion ? { suggestionId: roleSuggestionId(c.suggestion.kind) } : {}),
          });
          ids.push(made.task.id);
        }
        savedKeys.current[key] = ids[ids.length - 1];
      }
      // Today's 3 is the picked ones only; the rest are on today without being among them.
      const pickIds = picked.map((key) => savedKeys.current[key]).filter((id): id is string => !!id);
      for (const x of extras) {
        if (savedKeys.current[`x:${x.title}`]) continue;
        savedKeys.current[`x:${x.title}`] = (await createMyTask({
          kind: 'task', title: x.title, date: today,
          ...(x.suggestion?.order ? { orders: [x.suggestion.order] } : {}),
          ...(x.suggestion ? { suggestionId: roleSuggestionId(x.suggestion.kind) } : {}),
        })).task.id;
      }
      if (full && salesDay && targets && JSON.stringify(targets) !== JSON.stringify(salesDay.targets)) {
        await setTodayTargets(targets);
      }
      await saveMyTodayPicks({ date: today, ids: pickIds });
      if (share) await shareDayPlan(today);
      const answer = await answerDayPlanWithGame(one ? 'one' : 'planned', { full });
      const s = answer.state;
      // What planning paid today, for the done step (game mode only).
      setPlanGame(answer.game?.enabled ? answer.game : null);
      setShared(share);
      setStep('done');
      // Told once "Back to work" is pressed, so the page underneath does not reload behind the card.
      doneState.current = { state: s, picks: pickIds.length };
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your plan.');
    } finally {
      setBusy(false);
    }
  };
  const doneState = useRef<{ state: DayPlanReply['state']; picks: number } | null>(null);
  /** Each pick's saved task id, by key, so a retry after a failure saves nothing twice. */
  const savedKeys = useRef<Record<string, string>>({});
  const [planGame, setPlanGame] = useState<GameState | null>(null);

  /** Out without planning: anything already saved here still reaches the page underneath. */
  const told = () => { if (changed.current) window.dispatchEvent(new Event(DAILY_PLAN_CHANGED_EVENT)); };
  const leave = () => { told(); onClose(); };

  const snoozeLeft = nextSnoozeMinutes(reply.state.snoozes);
  const name = profile?.firstName || profile?.displayName?.split(' ')[0] || '';
  const hour = Number(officeNowTime().slice(0, 2));
  const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const loading = tasks === null || suggestions === null;
  // The whole-day plan has a targets step only for people who sell.
  const withTargets = full && !!salesDay;
  const dots = full ? (withTargets ? 5 : 4) : 3;
  const at = {
    pick: 0, think: 1, targets: 2,
    times: full ? (withTargets ? 3 : 2) : 1,
    share: full ? (withTargets ? 4 : 3) : 2,
    done: dots, off: 0,
  }[step];
  const questions = questionsFor(roleFlags);
  const head = (title: React.ReactNode, sub: React.ReactNode) => (
    <div className="shrink-0 bg-gradient-to-br from-brand-900 to-brand-700 px-5 pb-3 pt-4 text-white">
      <div className="flex items-start gap-2">
        <p className="flex-1 text-[11px] font-bold uppercase tracking-wider text-amber-300">
          {formatCalendarDate(today)} · <span data-es>Plan your day</span>
        </p>
        {onDemand && step !== 'done' && (
          <button type="button" onClick={leave} aria-label="Close" className="-mr-1 -mt-1 rounded p-1 text-white/70 hover:bg-white/10 hover:text-white">
            <X size={18} />
          </button>
        )}
      </div>
      <h2 id="plan-popup-title" className="mt-0.5 text-2xl font-bold leading-tight">{title}</h2>
      {sub && <p className="mt-0.5 text-sm text-brand-100">{typeof sub === 'string' ? <Bi>{sub}</Bi> : sub}</p>}
      {step !== 'done' && step !== 'off' && (
        <div className="mt-3 flex gap-1.5">
          {Array.from({ length: dots }, (_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= at ? 'bg-amber-300' : 'bg-white/20'}`} />)}
        </div>
      )}
    </div>
  );

  let body: React.ReactNode;
  let foot: React.ReactNode = null;
  const groupProps = {
    picked, also, onToggle: toggle, howOf, today, day: formatCalendarDate, busy: groupBusy,
    onHandle: (key: string, h: PlanHandling) => setHandling((x) => ({ ...x, [key]: h })),
    onEdit: (t: PersonalTask) => setEditing({ task: t }),
  };
  const closeProps = { onCloseTask: (t: PersonalTask, outcome: 'done' | 'notdone') => void closeCopy(t, outcome) };

  if (step === 'pick') {
    const groups = SUGGESTION_GROUPS
      .map((g) => ({ g, items: found.filter((c) => c.suggestion?.group === g) }))
      .filter((x) => x.items.length);
    // Folded by default: the suggested 3 already carry the most pressing of
    // it, and a first screen of ten groups made "Use these 3" the way to make
    // the pop-up go away rather than a choice (2026-12-01). Open when there is
    // nothing else on screen to choose from.
    const moreCount = groupCards.length + found.length + later.length;
    const moreOpen = showMore ?? (suggested.length === 0 && mine.length === 0 && weekChoices.length === 0);
    body = loading ? <Spinner /> : (
      <>
        {/* Said once, up front, in the person's own role's words. */}
        <div className="mb-3 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2">
          <p className="text-sm font-bold text-gray-900"><Bi>What is Today’s 3?</Bi></p>
          <p className="mt-0.5 text-xs text-gray-700"><Bi>{TODAYS_THREE_WHY[planRole]}</Bi></p>
          <p className="mt-0.5 text-xs text-gray-700"><Bi>{TODAYS_THREE_TAIL}</Bi></p>
        </div>
        {/* The last working day, from the list: what was planned and how it ended. */}
        {lastDay && (
          <div className="mb-3 flex items-start gap-2 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-700">
            <History size={14} className="mt-0.5 shrink-0 text-gray-500" />
            <span>
              <b>{formatCalendarDate(lastDay.date)}:</b> {lastDay.done} of {lastDay.total} done
              {lastDay.moved ? `, ${lastDay.moved} moved on` : ''}.
              {overPlanned && (
                <span className="mt-0.5 block font-semibold text-amber-800">
                  Lately you have finished about {overPlanned.typical} a day of what you planned. A short list you finish beats a long one you carry: plan close to {overPlanned.typical + 1} and leave room for what comes up.
                </span>
              )}
            </span>
          </div>
        )}
        {!weekPlanned && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-brand-300 px-3 py-2 text-xs text-gray-700">
            <Target size={14} className="shrink-0 text-brand-600" />
            <span className="min-w-0 flex-1"><Bi>No priorities for this week yet. Set three, and each morning’s plan will offer them.</Bi></span>
            <button type="button" data-es
              onClick={() => openPeriod('week', periodStartOf('week', today))}
              className="rounded-lg border border-brand-600 px-2.5 py-1 font-semibold text-brand-700 hover:bg-brand-50">
              Plan my week
            </button>
          </div>
        )}
        {suggested.length > 0 && (
          <div data-tour="popup-suggested" className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-800"><Sparkles size={12} className="mr-1 inline" />Suggested {suggested.length}</p>
              <button type="button" onClick={() => {
                const keys = suggested.map((c) => c.key);
                const rest = also.filter((k) => !keys.includes(k));
                setPicked(keys); setAlso(rest); setFull(false); goTimes([...keys, ...rest]);
              }}
                className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-brand-700">
                Use these {suggested.length}
              </button>
            </div>
            <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-sm font-semibold text-gray-900">
              {suggested.map((c) => <li key={c.key}>{c.title}</li>)}
            </ol>
          </div>
        )}
        <p className="mt-3 text-xs text-gray-500">
          <Bi>Use the suggested 3, or tick your own below — the first 3 you tick become Today’s 3. Anything more you tick goes on today too, with its own time. Already done something from an earlier day? Mark it Done.</Bi>
        </p>
        {weekChoices.length > 0 && <Group label="This week’s priorities" Icon={Flag} {...groupProps} items={weekChoices} />}
        {onToday.length > 0 && <Group label="Already on today" Icon={ListChecks} {...groupProps} {...closeProps} items={onToday} />}
        {lateOrDue.length > 0 && <Group label="Late or due" Icon={AlertCircle} {...groupProps} {...closeProps} items={lateOrDue} />}
        {closedHere.length > 0 && (
          <ul className="mt-1.5 space-y-1">
            {closedHere.map(({ task: t, outcome }) => (
              <li key={t.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 px-3 py-1.5 text-xs text-gray-600">
                <Check size={12} className={outcome === 'done' ? 'text-green-600' : 'text-gray-400'} />
                <span className="min-w-0 flex-1 truncate">
                  <span className="line-through">{t.title}</span>
                  {' · '}{outcome === 'done' ? 'Done' : 'Not done'}{t.date ? `, on ${formatCalendarDate(t.date)}` : ''}
                </span>
                <button type="button" disabled={groupBusy === t.id} onClick={() => void reopen(t)} data-es
                  className="font-semibold text-brand-700 hover:underline disabled:opacity-50">
                  Undo
                </button>
              </li>
            ))}
          </ul>
        )}
        {pulledChoices.length > 0 && <Group label="Brought in from your list" Icon={CalendarClock} {...groupProps} items={pulledChoices} />}
        {own.length > 0 && <Group label="Your own" Icon={Plus} {...groupProps} items={own} />}
        {moreCount > 0 && (
          <button type="button" onClick={() => setShowMore(!moreOpen)} aria-expanded={moreOpen}
            className="mt-4 flex w-full items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-left text-sm font-semibold text-gray-700 hover:border-brand-400">
            <Inbox size={14} className="text-gray-500" />
            <span className="flex-1"><span data-es>{moreOpen ? 'Show less' : 'Show more from TTMS and your list'}</span> · {moreCount}</span>
            <ChevronDown size={15} className={`transition-transform ${moreOpen ? 'rotate-180' : ''}`} />
          </button>
        )}
        {moreOpen && (
          <>
            {groupCards.length > 0 && (
              <>
                <p className="mb-1.5 mt-4 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-gray-400" data-es>
                  <CalendarDays size={12} /> One for each day
                </p>
                <ul className="space-y-1.5">
                  {groupCards.map((g) => (
                    <DayBoundCard key={g.key} group={g} day={formatCalendarDate} busy={groupBusy}
                      canAdd={offersAddToday(g, nowTime, MORNING_ASK_UNTIL)}
                      onClose={(t, outcome) => void closeCopy(t, outcome)} onAdd={() => void addTodayCopy(g)}
                      today={today} onToToday={(t) => void copyToToday(t)} />
                  ))}
                </ul>
              </>
            )}
            {groups.map(({ g, items }) => (
              <Group key={g} label={SUGGESTION_GROUP_LABEL[g]} Icon={GROUP_ICON[g]} {...groupProps} items={items} />
            ))}
            {later.length > 0 && <Group label="Coming up" Icon={CalendarClock} {...groupProps} items={later} />}
          </>
        )}
        {mine.length === 0 && found.length === 0 && groupCards.length === 0 && weekChoices.length === 0 && (
          <p className="mt-1 rounded-lg bg-gray-50 px-3 py-3 text-sm text-gray-600">
            <Bi>Nothing is due today on your list, and TTMS found nothing waiting on you. What are the three things that matter most today?</Bi>
          </p>
        )}
        <p className="mb-1.5 mt-4 text-[11px] font-bold uppercase tracking-wider text-gray-400" data-es>Something else?</p>
        <AddBox placeholder="Type it and press Add" onAdd={(t) => { setError(''); setNote(''); addOwn(t); }} />
        {/* The whole editor — steps, deadline, reminders, repeat, loads,
            people — for anybody who wants to set it up properly now. */}
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={() => setEditing({ task: null, initial: { kind: 'task', date: today } })} data-es
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:border-brand-500 hover:text-brand-700">
            <Plus size={13} /> Add a task with details
          </button>
          <button type="button" onClick={() => setEditing({ task: null, initial: { kind: 'event', date: today } })} data-es
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:border-brand-500 hover:text-brand-700">
            <CalendarPlus size={13} /> Add a meeting or event
          </button>
        </div>
        {note && <p className="mt-2 rounded-lg bg-green-50 px-3 py-1.5 text-xs font-medium text-green-800">{note}</p>}
        {match && (
          <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm">
            <p className="text-gray-800">
              <span data-es>You already have this one</span>: <b>{match.task.title}</b>
              <span className="block text-xs text-gray-600">{choiceFromTask(match.task, today, formatCalendarDate).why}</span>
            </p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              <button type="button" onClick={() => bringIn(match.task)} data-es
                className="rounded-lg bg-brand-600 px-3 py-1 text-xs font-bold text-white hover:bg-brand-700">
                Use that one
              </button>
              <button type="button" onClick={() => addOwn(match.title, true)} data-es
                className="rounded-lg border border-gray-300 bg-white px-3 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50">
                Add a new one
              </button>
            </div>
          </div>
        )}
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      </>
    );
    foot = (
      <>
        <div data-tour="popup-snooze" className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {!onDemand && snoozeLeft !== null && (
            <button type="button" onClick={() => { told(); onSnooze(); }} className="text-sm font-medium text-gray-600 underline hover:text-gray-900">
              Remind me in {snoozeLeft} min
            </button>
          )}
          {!onDemand && snoozeLeft === null && (
            <>
              <span className="basis-full text-xs font-semibold text-red-600"><Bi>You’ve put this off twice. Plan just one thing to get back to work.</Bi></span>
              <button type="button" disabled={loading}
                onClick={() => {
                  const key = picked[0] ?? suggested[0]?.key;
                  if (!key) { setError('Type one thing you will do today, then press Add.'); return; }
                  setPicked([key]); setAlso([]); setOne(true); setFull(false);
                  placeTimes([key]); setStep('share');
                }}
                className="rounded-lg bg-amber-500 px-3 py-1.5 text-sm font-bold text-[#3b2400] hover:bg-amber-400 disabled:opacity-50">
                Just one thing · 30 sec
              </button>
            </>
          )}
          {!onDemand && (
            <button type="button" onClick={() => setStep('off')} className="text-sm text-gray-400 hover:text-gray-700">
              I&rsquo;m off today
            </button>
          )}
        </div>
        <span className="flex-1" />
        <button type="button" data-tour="popup-full" disabled={!picked.length}
          onClick={() => { setFull(true); setOne(false); setStep('think'); }}
          className="rounded-lg border-2 border-brand-600 px-3 py-1.5 text-sm font-bold text-brand-700 hover:bg-brand-50 disabled:opacity-40">
          Plan my whole day
        </button>
        <button type="button" disabled={!picked.length} onClick={() => { setFull(false); setOne(false); goTimes(); }}
          className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-40">
          {picked.length ? `Plan these ${planned.length}` : 'Pick at least one'}
        </button>
      </>
    );
  } else if (step === 'think') {
    body = (
      <>
        {questions.map((q) => {
          const offered = found.filter((c) => c.suggestion && q.kinds.includes(c.suggestion.kind) && !planned.includes(c.key)).slice(0, 3);
          return (
            <div key={q.id} className="mb-4">
              <p className="text-sm font-semibold text-gray-900">{q.ask}</p>
              <p className="text-xs text-gray-500">{q.hint}</p>
              <p className="text-xs italic text-teal-700" lang="es">{q.es.ask}</p>
              {offered.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {offered.map((c) => {
                    const on = extras.some((x) => x.title === c.title);
                    return (
                      <button key={c.key} type="button"
                        onClick={() => setExtras((x) => (on ? x.filter((v) => v.title !== c.title) : [...x, { title: c.title, suggestion: c.suggestion }]))}
                        className={`rounded-full border px-2.5 py-1 text-xs font-medium ${on ? 'border-green-600 bg-green-50 text-green-700' : 'border-dashed border-gray-400 text-gray-600 hover:border-brand-500'}`}>
                        {on ? <Check size={11} className="mr-0.5 inline" /> : '+ '}{c.title}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        <AddBox placeholder="Anything else on your mind?" onAdd={(t) => {
          const title = t.slice(0, MAX_TASK_TITLE);
          setExtras((x) => (x.some((v) => v.title === title) ? x : [...x, { title, suggestion: null }]));
        }} />
        {extras.length > 0 && (
          <ul className="mt-2 space-y-1">
            {extras.map((x) => (
              <li key={x.title} className="flex items-center gap-2 text-sm text-gray-700">
                <Check size={13} className="text-green-600" /> <span className="flex-1 truncate">{x.title}</span>
                <button type="button" aria-label="Take it out" onClick={() => setExtras((v) => v.filter((y) => y.title !== x.title))} className="text-gray-300 hover:text-gray-600"><X size={14} /></button>
              </li>
            ))}
          </ul>
        )}
      </>
    );
    foot = (
      <>
        <BackButton onClick={() => setStep('pick')} />
        <span className="flex-1" />
        <button type="button" onClick={() => (withTargets ? setStep('targets') : goTimes())}
          className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-brand-700">
          {withTargets ? 'Next: today’s targets' : 'Next: block my time'}
        </button>
      </>
    );
  } else if (step === 'targets' && salesDay && targets) {
    body = (
      <>
        <TargetSteppers day={salesDay} value={targets} onChange={setTargets} />
        <p className="mt-3 text-xs text-gray-500">
          <Bi>For today only. Your Sales Manager sets the usual numbers; they and admins see how the day goes.</Bi>
        </p>
      </>
    );
    foot = (
      <>
        <BackButton onClick={() => setStep('think')} />
        <span className="flex-1" />
        <button type="button" onClick={() => goTimes()} className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-brand-700">
          Next: block my time
        </button>
      </>
    );
  } else if (step === 'times') {
    const options = day?.shift ? shiftQuarterHours(day.shift) : [];
    const events = (day?.items ?? []).filter((i) => i.kind === 'event');
    // The afternoon choice only means something before it starts, on a shift that runs past it.
    const offerFocus = !!day?.shift && day.shift.end > AFTERNOON_FROM && officeNowTime() < AFTERNOON_FROM && picked.length > 0;
    const chooseFocus = (f: FocusPlacement) => {
      setFocus(f);
      try { window.localStorage.setItem(FOCUS_PLACEMENT_KEY, f); } catch { /* this visit only */ }
      placeTimes(planned, { focus: f });
    };
    const total = planned.length + extras.length;
    body = (
      <>
        {!day?.shift && <p className="mb-2 text-sm text-gray-500"><Bi>No working hours are set for today, so pick times yourself or leave them without one.</Bi></p>}
        {overPlanned && total > overPlanned.typical + 1 && (
          <p className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
            That is {total} things. Lately you have finished about {overPlanned.typical} a day — consider leaving some for tomorrow.
          </p>
        )}
        {offerFocus && (
          <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs text-gray-600">
            <span data-es>Today’s 3 go</span>
            {(['first', 'afternoon'] as const).map((f) => (
              <button key={f} type="button" onClick={() => chooseFocus(f)} aria-pressed={focus === f} data-es
                className={`rounded-full border px-2.5 py-0.5 font-medium ${focus === f ? 'border-brand-600 bg-brand-600 text-white' : 'border-gray-300 text-gray-700 hover:border-brand-500'}`}>
                {f === 'first' ? 'As soon as possible' : 'In the afternoon'}
              </button>
            ))}
            <span className="text-gray-400" data-es>{focus === 'afternoon' ? 'From 1:00 — the morning stays free for calls' : ''}</span>
          </div>
        )}
        <ul className="space-y-1.5">
          {events.map((e) => (
            <li key={e.id} className="grid grid-cols-[7.5rem_1fr] items-center gap-2 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800">
              <span className="tabular-nums text-xs">{formatTime(e.time)}{e.endTime ? ` – ${formatTime(e.endTime)}` : ''}</span>
              <span className="truncate">{e.title}</span>
            </li>
          ))}
          {planned.map((key) => {
            const c = all.get(key);
            const time = times[key] ?? null;
            const extra = also.includes(key);
            const how = howOf(key);
            // Already booked today: that is its slot. Shown, not offered again —
            // it is moved on the Calendar, where its length can change too.
            const booked = how === 'keep' && c?.task?.date === today && c.task.time ? c.task : null;
            const minutes = lengthOf(key);
            return (
              <li key={key} className={`grid grid-cols-[7.5rem_1fr] items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${
                extra ? 'border border-amber-200 bg-white text-gray-800' : 'bg-amber-50 text-amber-900'
              }`}>
                {booked ? (
                  <span className="text-xs font-medium tabular-nums text-gray-800">
                    {timeRange(booked)}
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-green-700" data-es>Booked</span>
                  </span>
                ) : (
                  <span className="flex flex-col gap-1">
                    <select value={time ?? ''} aria-label={`When for ${c?.title ?? ''}`}
                      onChange={(e) => {
                        // A time chosen by hand stays put; the others move round it.
                        const pins = { ...pinned, [key]: e.target.value || null };
                        setPinned(pins);
                        placeTimes(planned, { pinned: pins });
                      }}
                      className="rounded border border-amber-300 bg-white px-1.5 py-0.5 text-xs font-medium text-gray-800">
                      <option value="">No set time</option>
                      {[...new Set([...(time ? [time] : []), ...options])].sort().map((o) => <option key={o} value={o}>{formatTime(o)}</option>)}
                    </select>
                    {time && (
                      <select value={minutes} aria-label={`How long for ${c?.title ?? ''}`}
                        onChange={(e) => {
                          const next = { ...lengths, [key]: Number(e.target.value) };
                          setLengths(next);
                          placeTimes(planned, { lengths: next });
                        }}
                        className="rounded border border-gray-200 bg-white px-1.5 py-0.5 text-[11px] font-normal text-gray-600">
                        {[...new Set([...PLAN_ITEM_LENGTHS, minutes])].sort((x, y) => x - y).map((m) => (
                          <option key={m} value={m}>{m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`}</option>
                        ))}
                      </select>
                    )}
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block truncate">
                    {!extra && <Sun size={12} className="mr-1 inline text-amber-500" />}{c?.title}
                  </span>
                  {time && !booked && (
                    <span className="block text-xs font-normal tabular-nums text-gray-500">{formatTime(time)} – {formatTime(addMinutes(time, minutes))}</span>
                  )}
                  {extra && <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400" data-es>Also today</span>}
                  {c?.task && how !== 'keep' && (
                    <span className="block text-xs font-normal text-amber-800" data-es>{PLAN_HANDLING_LABEL[how]}</span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        {extras.length > 0 && (
          <>
            <p className="mb-1 mt-4 text-[11px] font-bold uppercase tracking-wider text-gray-400" data-es>Also today, between blocks</p>
            <ul className="list-disc space-y-0.5 pl-5 text-sm text-gray-700">{extras.map((x) => <li key={x.title}>{x.title}</li>)}</ul>
          </>
        )}
        <p className="mt-3 text-xs text-gray-500"><Bi>Each one goes in the free time between your meetings, Today’s 3 first. Half an hour unless you change how long. Drag them on the Calendar later if the day changes.</Bi></p>
      </>
    );
    foot = (
      <>
        <BackButton onClick={() => setStep(full ? (withTargets ? 'targets' : 'think') : 'pick')} />
        <span className="flex-1" />
        <button type="button" onClick={() => setStep('share')} className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-brand-700">
          Looks good
        </button>
      </>
    );
  } else if (step === 'share') {
    // Exactly what publishDayPlan() copies: everything dated today and every
    // event that falls on it — not only the 3 — so the preview says so.
    const preview = [
      ...planned.map((key) => ({ id: key, title: all.get(key)?.title ?? '', time: times[key] ?? null })),
      ...extras.map((x) => ({ id: `x:${x.title}`, title: x.title, time: null as string | null })),
      ...(tasks ?? [])
        .filter((t) => !t.archived && !planned.includes(`t:${t.id}`) && t.inviteResponse !== 'declined'
          && (t.kind === 'event' ? occursOn(t, today) : t.date === today))
        .map((t) => ({ id: t.id, title: t.title, time: t.time })),
    ].sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99'));
    body = (
      <>
        <div className="overflow-hidden rounded-xl border border-gray-200">
          <div className="flex flex-wrap justify-between gap-2 bg-brand-50 px-3 py-2 text-sm font-bold text-brand-800">
            <span>{name ? `${name}’s plan` : 'Your plan'}</span><span>{formatCalendarDate(today)}</span>
          </div>
          <ul>
            {preview.map((p) => (
              <li key={p.id} className="flex gap-3 border-t border-gray-100 px-3 py-2 text-sm">
                <span className="w-20 shrink-0 tabular-nums text-gray-500">{p.time ? formatTime(p.time) : '—'}</span>
                <span className="min-w-0 flex-1 truncate text-gray-800">{p.title}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="mt-3 text-xs text-gray-500">
          <Bi>Your manager (and admins) see the names and times above — everything on your day, not only your 3 — and how many working days a month you share a plan. Notes, steps, contacts and whether you finish them stay private. Mark anything personal as Busy on the Calendar.</Bi>
        </p>
        {withTargets && targets && (
          <p className="mt-2 text-xs text-gray-600">
            <span className="font-semibold">Targets:</span>{' '}
            {targets.calls} calls · {targets.emails} emails · {targets.leads} new clients · {targets.quotes} quotes · {targets.referrals} referrals
          </p>
        )}
        {one && <p className="mt-2 text-xs font-semibold text-amber-800"><Bi>One is enough to get back to work. A bar stays at the top until you add the other two on Today.</Bi></p>}
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      </>
    );
    foot = (
      <>
        {!one && <BackButton onClick={() => setStep('times')} />}
        <span className="flex-1" />
        <button type="button" disabled={busy} onClick={() => void save(false)} className="text-sm font-medium text-gray-500 underline hover:text-gray-800 disabled:opacity-50">
          Keep it to myself
        </button>
        <button type="button" disabled={busy} onClick={() => void save(true)}
          className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50">
          {busy ? 'Saving…' : 'Share my plan'}
        </button>
      </>
    );
  } else if (step === 'done') {
    body = (
      <div className="py-2 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-green-600 text-white"><Check size={32} strokeWidth={3} /></div>
        <h3 className="mt-3 text-2xl font-bold text-gray-900">{one ? 'Good start' : full ? 'Whole day planned' : 'Day planned'}</h3>
        <p className="mt-1 text-sm text-gray-600">
          {shared ? <Bi>Your manager can see it now.</Bi> : <Bi>Kept to yourself. You can share it later from the Calendar.</Bi>}
        </p>
        <p className="mt-1 text-sm text-gray-600">
          Your {one ? 'one thing is' : `${picked.length} are`}{also.length ? ` and ${also.length} more ${also.length === 1 ? 'is' : 'are'}` : ''} on <Link href="/dashboard/planner" className="font-medium text-brand-700 hover:underline">Today</Link>.
        </p>
        {planGame && (
          <p className="mx-auto mt-3 inline-flex rounded-full bg-amber-50 px-3 py-1 text-sm font-semibold text-amber-800">
            Planning today: +{planGame.day?.planXp ?? 0} XP · Level {levelFor(planGame.xp).level}
          </p>
        )}
      </div>
    );
    foot = (
      <>
        <span className="flex-1" />
        <button type="button" autoFocus
          onClick={() => { const d = doneState.current; if (d) onPlanned(d.state, d.picks); else onClose(); }}
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-bold text-white hover:bg-brand-700">
          Back to work
        </button>
      </>
    );
  } else {
    body = (
      <div className="py-2 text-center">
        <Coffee size={32} className="mx-auto text-gray-400" />
        <h3 className="mt-2 text-xl font-bold text-gray-900"><Bi>Off today?</Bi></h3>
        <p className="mt-1 text-sm text-gray-600">
          <Bi>No time off is on record for you today, so TTMS will ask again tomorrow. If you are working, planning takes about a minute.</Bi>
        </p>
      </div>
    );
    foot = (
      <>
        <button type="button" onClick={() => { told(); onOff(); }} className="text-sm font-medium text-gray-600 underline hover:text-gray-900">Close for today</button>
        <span className="flex-1" />
        <button type="button" onClick={() => setStep('pick')} className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-brand-700">
          Plan now
        </button>
      </>
    );
  }

  const titles: Record<Step, [React.ReactNode, React.ReactNode]> = {
    pick: [`${hello}${name ? `, ${name}` : ''}. Here’s a plan.`, found.length ? 'Your list, plus what TTMS found waiting on you today.' : 'Pick the three things that matter most today.'],
    think: ['Think it through', 'A few questions to catch what isn’t on your list. Tap anything to add it to today.'],
    targets: ['Today’s targets', 'Starting points from your team lead. Change them for today if you need to.'],
    times: ['When will you do them?', 'Fitted into the free time between your meetings. Change any of them.'],
    share: ['Share it with your manager', 'This is what they will see.'],
    done: ['Planned', ''],
    off: ['Not working today?', ''],
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(6,12,28,.58)] p-3 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="plan-popup-title">
      <div className="flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {head(titles[step][0], titles[step][1])}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{body}</div>
        {foot && <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-gray-200 bg-gray-50 px-5 py-3">{foot}</div>}
      </div>
      {editing && (
        <TaskDirectoryProvider people={people}>
          <TaskEditor
            layout="panel"
            key={editing.task?.id ?? `new-${editing.initial?.kind ?? 'task'}`}
            task={editing.task}
            initial={editing.initial}
            columns={meta.columns}
            colorLabels={meta.colorLabels}
            noChannel={!(meta.settings.email && emailsAllowed !== false) && !meta.settings.chat}
            playing={meta.playing}
            items={tasks ?? []}
            onSave={saveEdited}
            onClose={() => setEditing(null)}
          />
        </TaskDirectoryProvider>
      )}
      {touring && (
        <PlannerTour steps={POPUP_TOUR} label="Planning" onClose={(how) => {
          setTouring(false);
          // Not the "Take the Planner tour" step on My journey: that is the Today tab's.
          if (how !== 'nothing') void recordTour('popup', false);
        }} />
      )}
    </div>
  );
}

function Group({ label, Icon, items, picked, also, onToggle, howOf, onHandle, today, day, busy, onEdit, onCloseTask }: {
  label?: string; Icon: typeof Truck; items: Choice[]; picked: string[]; also: string[]; onToggle: (key: string) => void;
  howOf: (key: string) => PlanHandling; onHandle: (key: string, h: PlanHandling) => void;
  today: string; day: (d: string) => string; busy: string | null;
  /** Open a task from the list in the full editor. */
  onEdit: (t: PersonalTask) => void;
  /**
   * Close a task left open on an earlier day, on that day, without planning
   * it — it was done, or it is not happening. Absent: rows offer no close.
   */
  onCloseTask?: (t: PersonalTask, outcome: 'done' | 'notdone') => void;
}) {
  // The other ways to plan a task from another day (copy with or without its
  // steps) stay behind "Change": the default is right nearly every time, and
  // three chips under every pick made the first screen a form (2026-12-01).
  const [changing, setChanging] = useState<Set<string>>(new Set());
  return (
    <>
      {label && (
        <p className="mb-1.5 mt-4 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-gray-400" data-es>
          <Icon size={12} /> {label}
        </p>
      )}
      <ul className={`space-y-1.5 ${label ? '' : 'mt-1.5'}`}>
        {items.map((c) => {
          const n = picked.indexOf(c.key) + 1;
          const extra = also.includes(c.key);
          const on = n > 0 || extra;
          // A task from another day, once picked, says what planning it for
          // today will do to it — and offers the other ways.
          const offered = on && c.task ? handlingsFor(planSituation(c.task, today), c.task.steps.length > 0) : [];
          const how = on ? howOf(c.key) : 'keep';
          return (
            <li key={c.key}>
              <div className={`flex items-stretch rounded-lg border ${
                n > 0 ? 'border-brand-600 bg-brand-50' : extra ? 'border-amber-400 bg-amber-50' : 'border-gray-200 bg-white hover:border-brand-400'
              }`}>
                <button type="button" onClick={() => onToggle(c.key)} aria-pressed={on}
                  title={on ? 'Take it out of the plan' : picked.length < MAX_TODAY_PICKS ? 'Pick it for Today’s 3' : 'Add it to today'}
                  className="flex min-w-0 flex-1 items-start gap-2.5 px-3 py-2 text-left">
                  <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 text-[11px] font-bold ${
                    n > 0 ? 'border-brand-600 bg-brand-600 text-white' : extra ? 'border-amber-500 bg-amber-500 text-white' : 'border-gray-400'
                  }`}>{n > 0 ? n : extra ? <Plus size={12} strokeWidth={3} /> : ''}</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-gray-900">{c.title}</span>
                    <span className="block text-xs text-gray-500">{extra ? <><span className="font-semibold text-amber-800" data-es>Also today</span> · </> : null}{c.why}</span>
                  </span>
                </button>
                {c.task && (
                  <button type="button" onClick={() => onEdit(c.task!)} aria-label={`Edit ${c.title}`} title="Open it with every detail"
                    className="shrink-0 px-2 text-gray-400 hover:text-brand-700">
                    <Pencil size={14} />
                  </button>
                )}
              </div>
              {/* From a day gone by and not planned: closed there, as it ended. */}
              {c.task && onCloseTask && !on && c.task.date && c.task.date < today && (
                <div className="ml-7 mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-gray-500" data-es>Already settled?</span>
                  <button type="button" disabled={busy === c.task.id} onClick={() => onCloseTask(c.task!, 'done')} data-es
                    className="inline-flex items-center gap-1 rounded-full border border-green-600 px-2.5 py-0.5 font-semibold text-green-700 hover:bg-green-50 disabled:opacity-50">
                    <Check size={11} /> Done
                  </button>
                  <button type="button" disabled={busy === c.task.id} onClick={() => onCloseTask(c.task!, 'notdone')} data-es
                    className="inline-flex items-center gap-1 rounded-full border border-gray-300 px-2.5 py-0.5 font-semibold text-gray-600 hover:border-red-400 hover:text-red-700 disabled:opacity-50">
                    <X size={11} /> Not done
                  </button>
                </div>
              )}
              {c.task && offered.length > 0 && how !== 'keep' && (
                <div className="ml-7 mt-1 border-l-2 border-brand-200 pl-3">
                  {!changing.has(c.key) && (
                    <p className="text-xs text-gray-600">
                      <span className="font-semibold text-brand-800" title={handlingHint(how, c.task, day)} data-es>{PLAN_HANDLING_LABEL[how]}</span>
                      {offered.length > 1 && (
                        <>
                          {' · '}
                          <button type="button" onClick={() => setChanging((x) => new Set(x).add(c.key))} data-es
                            className="font-semibold text-brand-700 hover:underline">
                            Change
                          </button>
                        </>
                      )}
                    </p>
                  )}
                  {changing.has(c.key) && offered.length > 1 && (
                    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`What to do with ${c.title}`}>
                      {offered.map((h) => (
                        <button key={h} type="button" role="radio" aria-checked={how === h} onClick={() => onHandle(c.key, h)} data-es
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                            how === h ? 'border-brand-600 bg-brand-600 text-white' : 'border-gray-300 bg-white text-gray-600 hover:border-brand-500'
                          }`}>
                          {h === 'copySteps' || h === 'copyBare' ? <Copy size={11} /> : <CalendarClock size={11} />}
                          {PLAN_HANDLING_LABEL[h]}
                        </button>
                      ))}
                    </div>
                  )}
                  {changing.has(c.key) && <p className="mt-1 text-xs text-gray-500">{handlingHint(how, c.task, day)}</p>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/**
 * One task that belongs to a day — the morning review, tomorrow's plan, the
 * same title on several dates. Its open copies from days gone by are closed
 * here, each on its own day, as Done or Not done; it is never moved onto
 * today, where it would sit beside today's own copy — except the monthly
 * planning slot, which may move within its own month (`mayMoveDayBound()`).
 * When today has none it offers one.
 */
function DayBoundCard({ group, day, busy, canAdd, onClose, onAdd, today, onToToday }: {
  group: DayBoundGroup; day: (d: string) => string; busy: string | null; canAdd: boolean;
  onClose: (t: PersonalTask, outcome: 'done' | 'notdone') => void; onAdd: () => void;
  today: string; onToToday: (t: PersonalTask) => void;
}) {
  const todays = group.todays[0] ?? null;
  return (
    <li className="rounded-lg border border-gray-200 bg-white px-3 py-2">
      <p className="text-sm font-semibold text-gray-900">{group.title}</p>
      {todays && (
        <p className="text-xs text-gray-500">
          <span data-es>Today</span>{todays.time ? ` ${timeRange(todays)}` : ''}
          {todays.kind === 'task' && todays.status === 'done' ? ' · done' : ''}
        </p>
      )}
      {group.earlier.map((t) => (
        <div key={t.id} className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
          <span className="min-w-0 flex-1 text-gray-600">
            {day(t.date!)}{t.time ? ` ${formatTime(t.time)}` : ''} · <span data-es>still open</span>
            {stepsLine(t) ? ` · ${stepsLine(t)}` : ''}
          </span>
          <button type="button" disabled={busy === t.id} onClick={() => onClose(t, 'done')} data-es
            className="inline-flex items-center gap-1 rounded-full border border-green-600 px-2.5 py-0.5 font-semibold text-green-700 hover:bg-green-50 disabled:opacity-50">
            <Check size={11} /> Done
          </button>
          <button type="button" disabled={busy === t.id} onClick={() => onClose(t, 'notdone')} data-es
            className="inline-flex items-center gap-1 rounded-full border border-gray-300 px-2.5 py-0.5 font-semibold text-gray-600 hover:border-red-400 hover:text-red-700 disabled:opacity-50">
            <X size={11} /> Not done
          </button>
          {mayMoveDayBound(t, today) && (
            <button type="button" disabled={busy === t.id} onClick={() => onToToday(t)} data-es
              title="Stays on its day marked Rescheduled; today's copy keeps its steps and how far they got"
              className="inline-flex items-center gap-1 rounded-full border border-gray-300 px-2.5 py-0.5 font-medium text-gray-600 hover:border-brand-500 hover:text-brand-700 disabled:opacity-50">
              <CalendarClock size={11} /> To today
            </button>
          )}
        </div>
      ))}
      {canAdd && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
          <span className="flex-1 text-gray-500" data-es>None for today</span>
          <button type="button" disabled={busy === group.key} onClick={onAdd} data-es
            className="inline-flex items-center gap-1 rounded-full bg-brand-600 px-2.5 py-0.5 font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
            <Plus size={11} /> {busy === group.key ? 'Adding…' : 'Add one for today'}
          </button>
        </div>
      )}
    </li>
  );
}

function AddBox({ placeholder, onAdd, disabled }: { placeholder: string; onAdd: (t: string) => void; disabled?: boolean }) {
  const [v, setV] = useState('');
  return (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (v.trim()) { onAdd(v.trim()); setV(''); } }}>
      <input value={v} onChange={(e) => setV(e.target.value)} maxLength={MAX_TASK_TITLE} placeholder={placeholder} aria-label={placeholder}
        disabled={disabled}
        className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 disabled:bg-gray-50" />
      <button type="submit" disabled={disabled || !v.trim()} className="rounded-lg border border-gray-300 px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40">
        Add
      </button>
    </form>
  );
}

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} data-es className="inline-flex items-center gap-1 text-sm font-medium text-gray-500 hover:text-gray-800">
      <ArrowLeft size={14} /> Back
    </button>
  );
}

function Spinner() {
  return (
    <div className="flex flex-col items-center gap-2 py-10 text-sm text-gray-500">
      <div className="h-7 w-7 animate-spin rounded-full border-4 border-brand-500 border-t-transparent" />
      <span data-es>Looking through your list and your loads…</span>
    </div>
  );
}

// ── Closing the day ──────────────────────────────────────────────────────────

/**
 * The same pop-up at the end of the shift: Today's 3 and everything else for
 * today, each one tap from Done, Not done or tomorrow (a reschedule that
 * carries its steps), then a receipt. Closing one is
 * an ordinary save, so game mode, streaks and repeats all behave as they do
 * anywhere else.
 *
 * "Close my day" records the close before the receipt is drawn (step 7), so
 * the receipt can show what game mode paid for the day; "Done" only puts the
 * card away. A day with nothing to look back on is recorded as skipped: it
 * closes quietly and earns nothing.
 */
function CloseDay({ today, onDone }: { today: string; onDone: (state: DayPlanReply['state'] | null) => void }) {
  const { formatCalendarDate } = useDateFormatters();
  // The answer goes once: the page above re-renders every second for the
  // bar's clock, and a fresh onDone each time must not mean a fresh save.
  const answered = useRef<Promise<DayPlanReply['state'] | null> | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const record = useCallback((skipped: boolean) => {
    if (!answered.current) {
      answered.current = answerDayPlanWithGame(skipped ? 'closeSkipped' : 'closed')
        .then((r) => { setGame(r.game); return r.state; })
        .catch(() => null);
    }
    return answered.current;
  }, []);
  const finish = useCallback(async (skipped: boolean) => { onDone(await record(skipped)); }, [onDone, record]);
  const [tasks, setTasks] = useState<PersonalTask[] | null>(null);
  const [pickIds, setPickIds] = useState<string[]>([]);
  /**
   * The rows, fixed when the card opens: Today's 3, then everything open for
   * today. Worked out once rather than from the live list, so a task closed
   * here stays on the card saying how it ended instead of dropping off it.
   */
  const [rowIds, setRowIds] = useState<string[]>([]);
  const [moved, setMoved] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState(false);
  const tomorrow = nextWorkingDay(today);
  const friday = new Date(`${today}T00:00:00Z`).getUTCDay() === 5;
  const lastFriday = friday && plusDays(today, 7).slice(0, 7) !== today.slice(0, 7);

  useEffect(() => {
    let live = true;
    listMyTasks().then((d) => {
      if (!live) return;
      const picks = picksIn(d.tasks, d.todayPicks, today).map((t) => t.id);
      setTasks(d.tasks);
      setPickIds(picks);
      setRowIds([...picks, ...tasksForToday(d.tasks, today).map((t) => t.id).filter((id) => !picks.includes(id))]);
    }).catch(() => { if (live) setTasks([]); });
    return () => { live = false; };
  }, [today]);

  const rows = useMemo(() => {
    if (!tasks) return [];
    const byId = new Map(tasks.map((t) => [t.id, t]));
    return rowIds.map((id) => byId.get(id)).filter((t): t is PersonalTask => !!t);
  }, [tasks, rowIds]);

  // "Review my plan for today", "Plan for tomorrow": a copy belongs to its own
  // day, so it is Done or Not done, never carried to tomorrow — tomorrow has
  // its own (the same rule as the planning pop-up's "One for each day").
  const dayBound = useMemo(() => new Set(tasks ? dayBoundGroups(tasks, today).flatMap((g) => g.ids) : []), [tasks, today]);

  // Nothing to look back on: close quietly rather than show an empty card.
  useEffect(() => {
    if (tasks && rows.length === 0 && moved.size === 0) void finish(true);
  }, [tasks, rows.length, moved.size, finish]);

  const replace = (t: PersonalTask, extra?: PersonalTask | null) => setTasks((list) => {
    const rest = (list ?? []).map((x) => (x.id === t.id ? t : x));
    return extra && !rest.some((x) => x.id === extra.id) ? [...rest, extra] : rest;
  });

  /** Done or Not done; pressing the one it already is opens it again. */
  const close = async (t: PersonalTask, outcome: 'done' | 'notdone') => {
    setBusy(t.id); setError('');
    try {
      const again = outcomeOf(t) === outcome;
      const r = await updateMyTask(t.id, again ? { status: 'todo' } : { status: 'done', outcome });
      replace(r.task, r.next);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save that.'); }
    finally { setBusy(null); }
  };

  /**
   * Tomorrow is a reschedule: today's stays on today marked Rescheduled, and
   * a copy carries on tomorrow at the same time with its steps and how far
   * they got (POST /api/me/tasks/{id}/reschedule). So today can be looked
   * back on, and nothing done on the way is lost.
   */
  const moveOn = async (t: PersonalTask) => {
    setBusy(t.id); setError('');
    try {
      const r = await rescheduleMyTask(t.id, { date: tomorrow });
      replace(r.task, r.copy);
      setMoved((m) => new Set(m).add(t.id));
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not move that.'); }
    finally { setBusy(null); }
  };

  const done = rows.filter((t) => outcomeOf(t) === 'done').length;
  const notDone = rows.filter((t) => outcomeOf(t) === 'notdone').length;
  const open = rows.filter((t) => t.status !== 'done').length;
  const picksDone = rows.filter((t) => pickIds.includes(t.id) && outcomeOf(t) === 'done').length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(6,12,28,.58)] p-3 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="close-day-title">
      <div className="flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="shrink-0 bg-gradient-to-br from-brand-900 to-brand-700 px-5 pb-4 pt-4 text-white">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300" data-es>Close the day</p>
          <h2 id="close-day-title" className="mt-0.5 text-2xl font-bold leading-tight">{receipt ? 'Day closed' : 'How did today go?'}</h2>
          <p className="mt-0.5 text-sm text-brand-100">
            {receipt ? 'See you tomorrow.' : 'Say what got done and what did not, and move the rest, so tomorrow starts clean.'}
          </p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {!tasks ? <Spinner /> : receipt ? (
            <div className="overflow-hidden rounded-xl border border-gray-200">
              <div className="flex justify-between bg-brand-800 px-4 py-3 text-white"><b className="text-lg" data-es>Today</b><span className="text-sm opacity-80">{formatCalendarDate(today)}</span></div>
              <Receipt label="Today’s 3 done" value={`${picksDone} of ${pickIds.length}`} />
              <Receipt label="Done today" value={String(done)} />
              <Receipt label="Not done" value={String(notDone)} />
              <Receipt label={friday ? 'Moved to Monday' : 'Moved to tomorrow'} value={String(moved.size)} />
              <Receipt label="Still open" value={String(open)} />
              {/* Game mode's line on the receipt: what today paid, the level, the streak. */}
              {game?.enabled && (
                <>
                  <Receipt label="XP today" value={`${dayOf(game, today).xp >= 0 ? '+' : ''}${dayOf(game, today).xp.toLocaleString('en-US')}`} />
                  <Receipt label="Level" value={`${levelFor(game.xp).level} · ${levelTitle(levelFor(game.xp).level, game.theme)}`} />
                  <Receipt label="Streak" value={`${game.streak} ${game.streak === 1 ? 'day' : 'days'}`} />
                </>
              )}
            </div>
          ) : (
            <>
              <ul className="space-y-1.5">
                {rows.map((t) => {
                  const how = outcomeOf(t);
                  const wasMoved = moved.has(t.id) || how === 'rescheduled';
                  const steps = stepsLine(t);
                  return (
                    <li key={t.id} className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 ${
                      how === 'done' ? 'border-transparent bg-green-50' : how === 'notdone' ? 'border-transparent bg-gray-50' : 'border-gray-200'
                    }`}>
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-sm font-medium ${how && how !== 'rescheduled' ? 'text-gray-500 line-through' : 'text-gray-900'}`}>
                          {pickIds.includes(t.id) && <Sun size={12} className="mr-1 inline text-amber-500" />}{t.title}
                        </span>
                        {(t.time || steps || (t.date && t.date < today)) && (
                          <span className="block text-xs text-gray-500">
                            {[t.date && t.date < today ? `From ${formatCalendarDate(t.date)}` : '', t.time ? timeRange(t) : '', steps].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </span>
                      {wasMoved ? (
                        <span className="text-xs font-semibold text-brand-700">{friday ? 'Moved to Monday' : 'Moved to tomorrow'}</span>
                      ) : (
                        <span className="flex flex-wrap items-center gap-1.5">
                          <button type="button" disabled={busy === t.id} onClick={() => void close(t, 'done')} aria-pressed={how === 'done'} data-es
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold disabled:opacity-50 ${
                              how === 'done' ? 'border-green-600 bg-green-600 text-white' : 'border-green-600 text-green-700 hover:bg-green-50'
                            }`}>
                            <Check size={11} /> Done
                          </button>
                          <button type="button" disabled={busy === t.id} onClick={() => void close(t, 'notdone')} aria-pressed={how === 'notdone'} data-es
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold disabled:opacity-50 ${
                              how === 'notdone' ? 'border-gray-600 bg-gray-600 text-white' : 'border-gray-300 text-gray-600 hover:border-red-400 hover:text-red-700'
                            }`}>
                            <X size={11} /> Not done
                          </button>
                          {!how && (!dayBound.has(t.id) || mayMoveDayBound(t, tomorrow)) && (
                            <button type="button" disabled={busy === t.id} onClick={() => void moveOn(t)}
                              title="Stays on today marked Rescheduled; tomorrow’s copy keeps its steps and how far they got"
                              className="inline-flex items-center gap-1 rounded-full border border-gray-300 px-2.5 py-0.5 text-xs font-medium text-gray-600 hover:border-brand-500 hover:text-brand-700 disabled:opacity-50">
                              <CalendarClock size={11} /> {friday ? 'Monday' : 'Tomorrow'}
                            </button>
                          )}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
              {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
              {/* Today's numbers, to fix a miscount before the day closes. Sellers only. */}
              <SalesTargetsCard compact />
            </>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-gray-200 bg-gray-50 px-5 py-3">
          {receipt ? (
            <>
              {/* Friday's close leads into the guided week (and, on the month's
                  last Friday, month) plan — the planning the Friday slot is for. */}
              {friday && (
                <button type="button" data-es
                  onClick={() => { void finish(false); openPeriod('week', periodAfter('week', periodStartOf('week', today))); }}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline">
                  <Clock size={14} /> Plan next week
                </button>
              )}
              {lastFriday && (
                <button type="button" data-es
                  onClick={() => { void finish(false); openPeriod('month', periodAfter('month', periodStartOf('month', today))); }}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline">
                  <Target size={14} /> Plan next month
                </button>
              )}
              <span className="flex-1" />
              <button type="button" autoFocus onClick={() => finish(false)} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-bold text-white hover:bg-brand-700">
                Done
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => finish(true)} className="text-sm font-medium text-gray-500 underline hover:text-gray-800">Not today</button>
              <span className="flex-1" />
              <button type="button" disabled={!tasks} onClick={async () => { await record(false); setReceipt(true); }}
                className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-40">
                Close my day
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Receipt({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between border-t border-dashed border-gray-200 px-4 py-2 text-sm">
      <span className="text-gray-700" data-es>{label}</span><b className="tabular-nums text-gray-900">{value}</b>
    </div>
  );
}
