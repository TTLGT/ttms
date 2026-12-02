'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CalendarCheck, CalendarClock, CalendarPlus, Check, CheckCircle2, Circle, Clock, Flag, Hash, History, Inbox, ListTodo, Plus, Search, Sun, Target, X,
  ZoomIn, ZoomOut,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { tickMyPriority, usePersonalTasks } from '@/lib/personalTasks';
import { useReminderEmails } from '@/lib/appSettings';
import { useTaskDirectory } from '@/lib/taskContacts';
import { getMyPlanningDay } from '@/lib/planning';
import { useDateFormatters } from '@/lib/useDateFormatters';
import TaskEditor from '@/components/tasks/TaskEditor';
import TaskWeekGrid, { MAX_ZOOM, ZOOM_STEPS } from '@/components/tasks/TaskWeekGrid';
import SeriesChoice, { asksSeries, editAsk, editedSeriesStart, type SeriesAsk } from '@/components/tasks/SeriesChoice';
import { EVENT_ICON, NOTE_STYLE, OCCURRENCE_DRAG_TYPE, TASK_DRAG_TYPE } from '@/components/tasks/taskStyle';
import { TaskDirectoryProvider } from '@/components/tasks/TaskContacts';
import { GameFeedback } from '@/components/tasks/TaskGame';
import { Confetti, DoneStamp, GameScene } from '@/components/tasks/GameRewards';
import { skinFor, type TaskSkin } from '@/components/tasks/taskSkins';
import { taskXp } from '@/types/taskGame';
import { Bi } from '@/components/spanish/Es';
import { SalesTargetsCard } from './SalesTargets';
import { TodayMissions } from './GameStrip';
import WeeklyRecap from './WeeklyRecap';
import QuickAdd from './QuickAdd';
import {
  byTime, calendarToday, deadlineDay, duplicateInput, formatTime, isOverdue, newBlockInput, occurrencesBetween, occursOn,
  type PersonalTask, type PersonalTaskInput, type SeriesScope,
} from '@/types/task';
import {
  MAX_TODAY_PICKS, canPickForToday, inboxTasks, picksIn, tasksForToday,
} from '@/types/planner';
import { officeNowTime, type PlanningDay } from '@/types/planning';
import { DAILY_PLAN_OPEN_EVENT, dayBoundGroups, mayMoveDayBound } from '@/types/dailyPlan';
import {
  PERIOD_PLAN_OPEN_EVENT, currentPlan, periodName, type PeriodKind, type PeriodPlan, type PeriodPlanOpenDetail,
} from '@/types/periodPlan';

/**
 * The Planner's Today tab: the day on one screen.
 *
 *  - **At a glance** — Today's 3 done so far, due today, late, meetings.
 *  - **Today's 3** — the three things that matter most, picked by the person
 *    (src/types/planner.ts). Ticking one off finishes the task itself.
 *  - **Quick add** (QuickAdd.tsx, shared with the Tasks tab) — one line of plain words, read by parseQuickAdd(), with
 *    chips showing what was understood before anything is saved.
 *  - **Your day** — the Calendar tab's own hour grid (TaskWeekGrid), one
 *    column for today, with the working hours (the same shift the planning
 *    card uses) tinted. Everything the Calendar does works here for today:
 *    click an empty hour to add an event, drag a block to another time, pull
 *    its bottom edge to change its length, and a date of a series asks how
 *    far the change reaches (SeriesChoice). Rows in Today's 3, Also today and
 *    the inbox can be dragged onto it to give them a time, in the drag format
 *    the Calendar's tray uses, so the drop is the grid's own handler.
 *    (2026-12-01: it was a read-only timeline that sent people to the
 *    Calendar tab to move anything; planning the day belongs where the day is.)
 *  - **The rest of today** — open tasks for today beyond the 3, each one
 *    tick from done and one tap from joining the 3.
 *  - **Left open** — tasks from days gone by that nobody closed: Done or Not
 *    done on their own day, or rescheduled to today (the reschedule route,
 *    so the old day keeps its record and the copy keeps its steps).
 *  - **The inbox** — open tasks with no day, each one tap from having one.
 *  - **Plan my day** opens the planning pop-up on demand, and "Add with
 *    details" / "Add an event" open the full editor dated today, so the day
 *    can be planned from here as well as from the pop-up.
 *
 * Everything is the person's own list through /api/me/tasks; nothing here
 * reads anybody else's. The `data-tour` attributes are what PlannerTour lights.
 *
 * With game mode on (step 7): the theme's scene above the day, its vehicle
 * travelling a stop for each pick finished, what each pick
 * is worth, a "Done" stamp as one is ticked, and confetti when the third is.
 * The XP itself is the server's, like everywhere else. Under the scene,
 * today's missions (G1 of the game mode redesign, 2026-11-29), so the page
 * the day starts on says how to earn XP today; the rest is on Missions.
 */
export default function TodayTab({ onOpenMissions }: { onOpenMissions?: () => void }) {
  const store = usePersonalTasks();
  const { tasks, columns, colorLabels, settings, game, notices, dismissNotice, error, setError, create, update, changeSeries, remove, reschedule, todayPicks, saveTodayPicks, periodPlans } = store;
  const { profile } = useAuth();
  const emailsAllowed = useReminderEmails();
  const { formatCalendarDate } = useDateFormatters();
  const [today, setToday] = useState('');
  // `on` is the date it was opened from: which date of a series is being edited.
  const [editing, setEditing] = useState<{ task: PersonalTask | null; on?: string; initial?: PersonalTaskInput; copyOf?: PersonalTask } | null>(null);
  // The "this one, the ones after, or all?" question, from the day grid or
  // the editor: the Calendar tab's arrangement, so both ask the same thing.
  const [seriesQ, setSeriesQ] = useState<{ ask: SeriesAsk; answered?: (saved: boolean) => void } | null>(null);
  const [picking, setPicking] = useState(false);
  const [day, setDay] = useState<PlanningDay | null>(null);
  const [mentionsWanted, setMentionsWanted] = useState(false);
  const { people } = useTaskDirectory(!!editing || mentionsWanted || (tasks ?? []).some((t) => t.contacts.length > 0));

  // The browser's day, read after mount like every task view.
  useEffect(() => { setToday(calendarToday()); }, []);

  // The working hours only: one request, the same the planning card makes.
  useEffect(() => {
    if (!today) return;
    let live = true;
    getMyPlanningDay(today).then((d) => { if (live) setDay(d); }).catch(() => { /* the timeline falls back to the items alone */ });
    return () => { live = false; };
  }, [today]);

  const list = useMemo(() => tasks ?? [], [tasks]);
  const picks = useMemo(() => (today ? picksIn(list, todayPicks, today) : []), [list, todayPicks, today]);
  const inbox = useMemo(() => inboxTasks(list), [list]);
  const dueNow = useMemo(() => (today ? tasksForToday(list, today) : []), [list, today]);
  // The same task on different days ("Plan for tomorrow"): an old copy is
  // closed on its own day, never rescheduled onto today beside today's own —
  // the planning pop-up's rule (dayBoundGroups()).
  const dayBound = useMemo(() => new Set(today ? dayBoundGroups(list, today).flatMap((g) => g.ids) : []), [list, today]);
  const lateCount = dueNow.filter((t) => isOverdue(t, today)).length;
  const meetings = useMemo(
    () => (today ? list.filter((t) => t.kind === 'event' && !t.archived && t.inviteResponse !== 'declined' && occursOn(t, today)) : []),
    [list, today],
  );

  const pickIds = picks.map((t) => t.id);
  // Everything else open for today, and what was left open on earlier days.
  const restOfToday = dueNow.filter((t) => !pickIds.includes(t.id) && !(t.date && t.date < today));
  const leftOpen = dueNow.filter((t) => !pickIds.includes(t.id) && !!t.date && t.date < today)
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const [busyId, setBusyId] = useState<string | null>(null);
  const settle = async (t: PersonalTask, how: 'done' | 'notdone' | 'today') => {
    setBusyId(t.id);
    try {
      if (how === 'today') await reschedule(t.id, { date: today, time: null });
      else await update(t.id, { status: 'done', outcome: how });
    } finally { setBusyId(null); }
  };
  const playing = !!game?.enabled;
  const skin = skinFor(playing ? game?.theme : null);
  const doneOfPicks = picks.filter((t) => t.status === 'done').length;

  // The stamp lands only for a pick ticked on this visit, and the confetti
  // only when the third is ticked here — never on loading a day already done.
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [burst, setBurst] = useState(0);
  const lastDone = useRef<number | null>(null);
  useEffect(() => {
    if (tasks === null || !today) return;
    const before = lastDone.current;
    lastDone.current = doneOfPicks;
    if (playing && before !== null && before < MAX_TODAY_PICKS && doneOfPicks === MAX_TODAY_PICKS && picks.length === MAX_TODAY_PICKS) {
      setBurst((b) => b + 1);
    }
  }, [doneOfPicks, picks.length, playing, tasks, today]);
  const setPicks = (ids: string[]) => saveTodayPicks({ date: today, ids });
  const addPick = (id: string) => {
    if (pickIds.includes(id) || pickIds.length >= MAX_TODAY_PICKS) return;
    setPicks([...pickIds, id]);
  };

  const first = profile?.firstName || profile?.displayName?.split(' ')[0] || '';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  // The Calendar tab's save: a date of a series asks how far the change
  // reaches before anything is written (editAsk() in SeriesChoice.tsx).
  const save = async (input: PersonalTaskInput) => {
    const task = editing?.task;
    if (task && asksSeries(task) && input.kind === task.kind) {
      const ask = editAsk(task, editing?.on ?? task.date ?? '', input);
      if (!ask) { setEditing(null); return; }
      if (ask !== 'plain') {
        const saved = await new Promise<boolean>((answered) => setSeriesQ({ ask, answered }));
        if (saved) setEditing(null);
        return;
      }
    }
    if (task) await update(task.id, editedSeriesStart(task, editing?.on, input));
    else await create(input);
    setEditing(null);
  };
  const answerSeries = async (scope: SeriesScope) => {
    const asked = seriesQ;
    if (!asked) return;
    setSeriesQ(null);
    await changeSeries(asked.ask.task, scope, asked.ask.move, asked.ask.rest);
    asked.answered?.(true);
  };

  const editor = editing && (
    <TaskEditor
      // The Planner's side panel (step 5), the same one the Tasks tab opens.
      layout="panel"
      key={editing.task?.id ?? (editing.copyOf ? `copy-${editing.copyOf.id}` : 'new')}
      // A date of a series opens on that date, as on the Calendar tab.
      task={editing.task && editing.on && editing.task.kind === 'event' && asksSeries(editing.task)
        ? { ...editing.task, date: editing.on }
        : editing.task}
      initial={editing.initial}
      copyOf={editing.copyOf?.title}
      columns={columns}
      colorLabels={colorLabels}
      noChannel={!(settings.email && emailsAllowed !== false) && !settings.chat}
      playing={!!game?.enabled}
      items={list}
      onSave={save}
      onDelete={editing.task ? () => { remove(editing.task!.id); setEditing(null); } : undefined}
      onDuplicate={editing.task ? () => setEditing({ task: null, initial: duplicateInput(editing.task!), copyOf: editing.task! }) : undefined}
      onReschedule={editing.task ? async (date, time) => { await reschedule(editing.task!.id, { date, time }); setEditing(null); } : undefined}
      // Work blocks, as from the Calendar tab: swap the panel to a new block
      // for this task (or one of its steps), dated today.
      onScheduleBlock={editing.task?.kind === 'task'
        ? (stepId) => setEditing({ task: null, initial: newBlockInput(editing.task!, stepId, today) })
        : undefined}
      onAddAndScheduleBlock={editing.task ? undefined : async (input, _place, stepId) => {
        const made = await create(input);
        if (made && made.kind === 'task') setEditing({ task: null, initial: newBlockInput(made, stepId, today) });
      }}
      onOpenItem={(t) => setEditing({ task: t })}
      onClose={() => setEditing(null)}
    />
  );

  if (tasks === null || !today) {
    return (
      <div className="flex justify-center py-16">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-500 border-t-transparent" />
      </div>
    );
  }

  return (
    <TaskDirectoryProvider people={people}>
      <div className="px-4 pb-8 pt-2 sm:px-6 lg:px-8">
        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => setError('')} aria-label="Dismiss"><X size={14} /></button>
          </div>
        )}

        {playing && game && (
          <div>
            {/* Monday's look back at last week (G5), once, above the scene. */}
            <WeeklyRecap game={game} />
            <GameScene game={game} skin={skin} today={today} planned={picks.length > 0} reached={doneOfPicks} />
            {onOpenMissions && <TodayMissions game={game} onOpen={onOpenMissions} />}
          </div>
        )}

        {/* At a glance */}
        <div data-tour="glance" className="mb-5 flex flex-wrap items-end gap-x-6 gap-y-3 rounded-xl border border-gray-200 bg-white px-5 py-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm text-gray-500">{formatCalendarDate(today)}</p>
            <h2 className="text-2xl font-bold text-gray-900">{greeting}{first ? `, ${first}` : ''}</h2>
          </div>
          <Glance label="Today's 3" value={`${doneOfPicks} of ${picks.length || MAX_TODAY_PICKS}`} tone={picks.length > 0 && doneOfPicks === picks.length ? 'green' : 'brand'} />
          <Glance label="For today" value={String(dueNow.length - lateCount)} tone="brand" />
          <Glance label="Late" value={String(lateCount)} tone={lateCount ? 'red' : 'gray'} />
          <Glance label="Meetings" value={String(meetings.length)} tone="gray" />
          {/* The planning pop-up, on demand: the same plan, from here. */}
          <button type="button" data-tour="plan-day" onClick={() => window.dispatchEvent(new Event(DAILY_PLAN_OPEN_EVENT))}
            className="inline-flex items-center gap-1.5 self-center rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-700">
            <CalendarCheck size={15} /> <span data-es>Plan my day</span>
          </button>
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-5">
            <div className="space-y-2">
              <QuickAdd today={today} people={people} onWantPeople={() => setMentionsWanted(true)} onAdd={create} />
              {/* The whole editor, dated today: steps, deadline, reminders,
                  repeats, loads and people for anybody who wants them now. */}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setEditing({ task: null, initial: { kind: 'task', date: today } })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:border-brand-500 hover:text-brand-700">
                  <Plus size={14} /> <span data-es>Add with details</span>
                </button>
                <button type="button" onClick={() => setEditing({ task: null, initial: { kind: 'event', date: today } })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:border-brand-500 hover:text-brand-700">
                  <CalendarPlus size={14} /> <span data-es>Add an event</span>
                </button>
              </div>
            </div>

            {/* Today's 3 */}
            <section data-tour="today3" className="rounded-xl border border-gray-200 bg-white p-4">
              <div className="mb-3 flex items-center gap-2">
                <Sun size={16} className="text-amber-500" />
                <h3 className="flex-1 text-base font-semibold text-gray-900"><Bi>Today&rsquo;s 3</Bi></h3>
                {picks.length > 0 && picks.length < MAX_TODAY_PICKS && (
                  <button type="button" onClick={() => setPicking(true)} className="text-sm font-medium text-brand-700 hover:underline">
                    Pick another
                  </button>
                )}
              </div>
              {picks.length === 0 ? (
                <div className="rounded-lg border-2 border-dashed border-gray-200 px-4 py-6 text-center">
                  <p className="text-sm text-gray-600"><Bi>What are the three things that matter most today?</Bi></p>
                  <button type="button" onClick={() => setPicking(true)}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-700">
                    <Plus size={15} /> Pick today&rsquo;s 3
                  </button>
                </div>
              ) : (
                <ol className="space-y-2">
                  {picks.map((t, i) => (
                    <PickRow key={t.id} n={i + 1} task={t} today={today}
                      game={playing ? { skin, fresh: ticked.has(t.id) } : null}
                      onToggle={() => {
                        if (t.status !== 'done') setTicked((s) => new Set(s).add(t.id));
                        update(t.id, { status: t.status === 'done' ? 'todo' : 'done' });
                      }}
                      onOpen={() => setEditing({ task: t })}
                      onRemove={() => setPicks(pickIds.filter((id) => id !== t.id))}
                    />
                  ))}
                  {Array.from({ length: MAX_TODAY_PICKS - picks.length }, (_, i) => (
                    <li key={`empty-${i}`}>
                      <button type="button" onClick={() => setPicking(true)}
                        className="flex w-full items-center gap-3 rounded-lg border-2 border-dashed border-gray-200 px-3 py-2.5 text-left text-sm text-gray-400 hover:border-brand-300 hover:text-brand-700">
                        <span className="font-semibold">{picks.length + i + 1}</span> Pick one
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              {picks.length === MAX_TODAY_PICKS && doneOfPicks === MAX_TODAY_PICKS && (
                <p className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-sm font-semibold text-green-700">
                  <Bi>All three done. Whatever you do next is a bonus.</Bi>
                </p>
              )}
            </section>

            {/* This week's and this month's priorities (src/types/periodPlan.ts). */}
            <PrioritiesCard
              week={currentPlan(periodPlans, 'week', today)}
              month={currentPlan(periodPlans, 'month', today)}
              onError={setError}
            />

            {/* The rest of today */}
            <section data-tour="rest-of-today" className="rounded-xl border border-gray-200 bg-white p-4">
              <div className="mb-1 flex items-center gap-2">
                <ListTodo size={16} className="text-brand-600" />
                <h3 className="flex-1 text-base font-semibold text-gray-900"><Bi>Also today</Bi></h3>
                <span className="text-sm text-gray-400">{restOfToday.length}</span>
              </div>
              {restOfToday.length === 0 ? (
                <p className="rounded-lg bg-gray-50 px-3 py-3 text-sm text-gray-500"><Bi>Nothing else open for today. Add one above, or bring one in from the inbox.</Bi></p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {restOfToday.map((t) => {
                    const when = whenOf(t, today, formatCalendarDate);
                    return (
                      <li key={t.id} {...dragToDay(t)} className="flex cursor-grab flex-wrap items-center gap-2 rounded-lg border border-gray-200 px-3 py-2">
                        <button type="button" disabled={busyId === t.id} onClick={() => void settle(t, 'done')} aria-label="Mark done"
                          className="shrink-0 text-gray-400 hover:text-green-600 disabled:opacity-50"><Circle size={20} /></button>
                        <button type="button" onClick={() => setEditing({ task: t })} className="min-w-0 flex-1 text-left">
                          <span className="block truncate text-sm font-medium text-gray-800 hover:underline">{t.title}</span>
                          {(when || t.priority === 'high') && (
                            <span className="flex flex-wrap gap-2 text-xs text-gray-500">
                              {t.priority === 'high' && <span className="inline-flex items-center gap-0.5 text-red-600"><Flag size={11} /> Urgent</span>}
                              {when && <span className={when.late ? 'font-semibold text-red-600' : ''}>{when.text}</span>}
                            </span>
                          )}
                        </button>
                        {pickIds.length < MAX_TODAY_PICKS && !t.planning && (
                          <InboxButton onClick={() => addPick(t.id)}>Today&rsquo;s 3</InboxButton>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Left open on earlier days */}
            {leftOpen.length > 0 && (
              <section data-tour="left-open" className="rounded-xl border border-amber-200 bg-white p-4">
                <div className="mb-1 flex items-center gap-2">
                  <History size={16} className="text-amber-600" />
                  <h3 className="flex-1 text-base font-semibold text-gray-900"><Bi>Left open on earlier days</Bi></h3>
                  <span className="text-sm text-gray-400">{leftOpen.length}</span>
                </div>
                <p className="mb-3 text-sm text-gray-500">
                  <Bi>Close each one on its own day — Done or Not done — or carry it to today. Carried over, it keeps its steps and how far they got.</Bi>
                </p>
                <ul className="space-y-1.5">
                  {leftOpen.slice(0, 30).map((t) => (
                    <li key={t.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 px-3 py-2">
                      <button type="button" onClick={() => setEditing({ task: t })} className="min-w-0 flex-1 text-left">
                        <span className="block truncate text-sm font-medium text-gray-800 hover:underline">{t.title}</span>
                        <span className="block text-xs text-gray-500">{formatCalendarDate(t.date!)}{t.time ? ` · ${formatTime(t.time)}` : ''}</span>
                      </button>
                      <div className="flex flex-wrap gap-1">
                        <button type="button" disabled={busyId === t.id} onClick={() => void settle(t, 'done')} data-es
                          className="inline-flex items-center gap-1 rounded-full border border-green-600 px-2.5 py-0.5 text-xs font-semibold text-green-700 hover:bg-green-50 disabled:opacity-50">
                          <Check size={11} /> Done
                        </button>
                        <button type="button" disabled={busyId === t.id} onClick={() => void settle(t, 'notdone')} data-es
                          className="inline-flex items-center gap-1 rounded-full border border-gray-300 px-2.5 py-0.5 text-xs font-semibold text-gray-600 hover:border-red-400 hover:text-red-700 disabled:opacity-50">
                          <X size={11} /> Not done
                        </button>
                        {(!dayBound.has(t.id) || mayMoveDayBound(t, today)) && (
                          <button type="button" disabled={busyId === t.id} onClick={() => void settle(t, 'today')} data-es
                            title="Stays on its day marked Rescheduled; today's copy keeps its steps and how far they got"
                            className="inline-flex items-center gap-1 rounded-full border border-gray-300 px-2.5 py-0.5 text-xs font-medium text-gray-600 hover:border-brand-500 hover:text-brand-700 disabled:opacity-50">
                            <CalendarClock size={11} /> To today
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                  {leftOpen.length > 30 && (
                    <li className="px-1 pt-1 text-sm text-gray-500">
                      And {leftOpen.length - 30} more on the <Link href="/dashboard/planner?tab=tasks" className="text-brand-700 hover:underline">Tasks tab</Link>.
                    </li>
                  )}
                </ul>
              </section>
            )}

            {/* Inbox */}
            <section data-tour="inbox" className="rounded-xl border border-gray-200 bg-white p-4">
              <div className="mb-1 flex items-center gap-2">
                <Inbox size={16} className="text-gray-500" />
                <h3 className="flex-1 text-base font-semibold text-gray-900"><Bi>Inbox</Bi></h3>
                <span className="text-sm text-gray-400">{inbox.length}</span>
              </div>
              <p className="mb-3 text-sm text-gray-500"><Bi>Tasks with no day yet. Give each one a day so it doesn’t get lost.</Bi></p>
              {inbox.length === 0 ? (
                <p className="rounded-lg bg-gray-50 px-3 py-3 text-sm text-gray-500"><Bi>Nothing waiting. Everything you’ve written down has a day.</Bi></p>
              ) : (
                <ul className="space-y-1.5">
                  {inbox.slice(0, 30).map((t) => (
                    <li key={t.id} {...dragToDay(t)} className="flex cursor-grab flex-wrap items-center gap-2 rounded-lg border border-gray-200 px-3 py-2">
                      <button type="button" onClick={() => setEditing({ task: t })} className="min-w-0 flex-1 truncate text-left text-sm font-medium text-gray-800 hover:underline">
                        {t.title}
                      </button>
                      <div className="flex gap-1">
                        <InboxButton onClick={() => update(t.id, { date: today })}>Today</InboxButton>
                        <InboxButton onClick={() => update(t.id, { date: addDays(today, 1) })}>Tomorrow</InboxButton>
                        {pickIds.length < MAX_TODAY_PICKS && (
                          <InboxButton onClick={() => { update(t.id, { date: today }); addPick(t.id); }}>Today&rsquo;s 3</InboxButton>
                        )}
                      </div>
                    </li>
                  ))}
                  {inbox.length > 30 && (
                    <li className="px-1 pt-1 text-sm text-gray-500">
                      And {inbox.length - 30} more on the <Link href="/dashboard/planner?tab=tasks" className="text-brand-700 hover:underline">Tasks tab</Link>.
                    </li>
                  )}
                </ul>
              )}
            </section>
          </div>

          <div className="min-w-0 space-y-5 self-start">
            <DayGrid today={today} day={day} items={list}
              onOpen={(t, on) => setEditing({ task: t, on })}
              onAdd={(initial) => setEditing({ task: null, initial })}
              onUpdate={(id, input) => { void update(id, input); }}
              onAskSeries={(ask) => setSeriesQ({ ask })} />
            {/* Brokers and Sales Managers only — it draws nothing for anybody else. */}
            <SalesTargetsCard />
          </div>
        </div>

        {picking && (
          <PickDialog
            today={today}
            tasks={list}
            picked={pickIds}
            onPick={(t) => {
              const ids = [...pickIds, t.id];
              setPicks(ids);
              if (ids.length >= MAX_TODAY_PICKS) setPicking(false);
            }}
            onClose={() => setPicking(false)}
          />
        )}

        <GameFeedback notices={notices} theme={game?.theme ?? 'freight'} onDismiss={dismissNotice} />
        <Confetti fire={burst} colors={[skin.accent, '#22c55e', '#3b82f6', '#f59e0b', '#ef4444']} />
        {editor}
        {seriesQ && (
          <SeriesChoice
            ask={seriesQ.ask}
            onPick={answerSeries}
            onCancel={() => { seriesQ.answered?.(false); setSeriesQ(null); }}
          />
        )}
      </div>
    </TaskDirectoryProvider>
  );
}

/**
 * The week's and the month's priorities, ticked off here as they get done,
 * with the way into the guided plan for each. A week with no plan says so,
 * which is most of the reason the card exists: a day planned with no week
 * behind it is the habit this is meant to change.
 */
function PrioritiesCard({ week, month, onError }: { week: PeriodPlan | null; month: PeriodPlan | null; onError: (e: string) => void }) {
  const { formatCalendarDate } = useDateFormatters();
  const [busy, setBusy] = useState<string | null>(null);
  const open = (kind: PeriodKind) => window.dispatchEvent(new CustomEvent<PeriodPlanOpenDetail>(PERIOD_PLAN_OPEN_EVENT, { detail: { kind } }));
  const tick = async (plan: PeriodPlan, id: string, done: boolean) => {
    setBusy(id);
    try { await tickMyPriority(plan.kind, plan.start, id, done); }
    catch (e) { onError(e instanceof Error ? e.message : 'Could not save that.'); }
    finally { setBusy(null); }
  };
  const list = (plan: PeriodPlan) => (
    <ul className="space-y-1">
      {plan.priorities.map((p) => (
        <li key={p.id}>
          <button type="button" disabled={busy === p.id} onClick={() => void tick(plan, p.id, !p.done)} aria-pressed={p.done}
            className="flex w-full items-center gap-2 rounded-lg px-1 py-1 text-left text-sm hover:bg-gray-50 disabled:opacity-60">
            {p.done ? <CheckCircle2 size={18} className="shrink-0 text-green-600" /> : <Circle size={18} className="shrink-0 text-gray-400" />}
            <span className={p.done ? 'text-gray-500 line-through' : 'font-medium text-gray-900'}>{p.title}</span>
          </button>
        </li>
      ))}
    </ul>
  );
  return (
    <section data-tour="priorities" className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="mb-2 flex items-center gap-2">
        <Target size={16} className="text-brand-600" />
        <h3 className="flex-1 text-base font-semibold text-gray-900"><Bi>This week’s priorities</Bi></h3>
        <button type="button" onClick={() => open('week')} className="text-sm font-medium text-brand-700 hover:underline" data-es>
          {week ? 'Change' : 'Plan my week'}
        </button>
      </div>
      {week ? (
        <>
          {list(week)}
          {week.success && <p className="mt-1.5 text-xs italic text-gray-500">“{week.success}”</p>}
        </>
      ) : (
        <p className="rounded-lg bg-gray-50 px-3 py-3 text-sm text-gray-600">
          <Bi>No priorities for this week yet. Three for the week, and each morning’s plan will offer them. About five minutes.</Bi>
        </p>
      )}
      <div className="mt-3 border-t border-gray-100 pt-2">
        <div className="flex items-center gap-2">
          <p className="flex-1 text-xs font-bold uppercase tracking-wider text-gray-400">
            {month ? periodName('month', month.start, formatCalendarDate) : <span data-es>This month</span>}
          </p>
          <button type="button" onClick={() => open('month')} className="text-xs font-medium text-brand-700 hover:underline" data-es>
            {month ? 'Change' : 'Plan my month'}
          </button>
        </div>
        {month ? list(month) : <p className="text-xs text-gray-500"><Bi>No priorities for this month yet.</Bi></p>}
      </div>
    </section>
  );
}

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * 86_400_000).toISOString().slice(0, 10);
}

function Glance({ label, value, tone }: { label: string; value: string; tone: 'brand' | 'green' | 'red' | 'gray' }) {
  const color = { brand: 'text-brand-700', green: 'text-green-700', red: 'text-red-600', gray: 'text-gray-700' }[tone];
  return (
    <div className="text-right">
      <p className={`text-xl font-bold tabular-nums ${color}`}>{value}</p>
      <p className="text-xs text-gray-500" data-es>{label}</p>
    </div>
  );
}

function InboxButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      className="rounded-full border border-gray-300 px-2.5 py-0.5 text-xs font-medium text-gray-600 hover:border-brand-500 hover:text-brand-700">
      {children}
    </button>
  );
}

/** When a task is: its time today, its day if another, or how late it is. */
function whenOf(t: PersonalTask, today: string, fmt: (iso: string) => string): { text: string; late: boolean } | null {
  const late = isOverdue(t, today);
  const deadline = deadlineDay(t);
  if (late && deadline) {
    const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${deadline}T00:00:00Z`)) / 86_400_000);
    return { text: days <= 0 ? 'Due today' : days === 1 ? '1 day late' : `${days} days late`, late: days > 0 };
  }
  if (t.date === today && t.time) return { text: formatTime(t.time), late: false };
  if (t.date && t.date !== today) return { text: fmt(t.date), late: false };
  return null;
}

function PickRow({ n, task, today, game, onToggle, onOpen, onRemove }: {
  n: number; task: PersonalTask; today: string;
  /** Game mode's look: what the pick is worth, and the stamp. Null with it off. */
  game: { skin: TaskSkin; fresh: boolean } | null;
  onToggle: () => void; onOpen: () => void; onRemove: () => void;
}) {
  const { formatCalendarDate } = useDateFormatters();
  const done = task.status === 'done';
  const when = whenOf(task, today, formatCalendarDate);
  return (
    <li {...(done ? {} : dragToDay(task))}
      className={`relative flex items-center gap-3 overflow-hidden rounded-lg border px-3 py-2.5 ${done ? 'border-transparent bg-green-50' : 'cursor-grab border-gray-200 bg-white'}`}>
      <span className="w-4 text-sm font-semibold text-gray-400">{n}</span>
      <button type="button" onClick={onToggle} aria-label={done ? 'Mark not done' : 'Mark done'}
        className={`shrink-0 ${done ? 'text-green-600' : 'text-gray-400 hover:text-green-600'}`}>
        {done ? <CheckCircle2 size={22} /> : <Circle size={22} />}
      </button>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <span className={`block truncate text-sm font-semibold ${done ? 'text-gray-500 line-through' : 'text-gray-900'}`}>{task.title}</span>
        <span className="flex flex-wrap gap-2 text-xs text-gray-500">
          {task.priority === 'high' && <span className="inline-flex items-center gap-0.5 text-red-600"><Flag size={11} /> Urgent</span>}
          {when && <span className={when.late ? 'font-semibold text-red-600' : ''}>{when.text}</span>}
          {task.orders.map((o) => <span key={o.id} className="inline-flex items-center"><Hash size={11} />{o.number}</span>)}
          {game && !done && <span className="font-semibold text-amber-700">+{taskXp(task, today).xp} XP</span>}
        </span>
      </button>
      {game && done && <DoneStamp skin={game.skin} fresh={game.fresh} />}
      <button type="button" onClick={onRemove} aria-label="Take out of Today's 3" title="Take out of Today's 3"
        className="text-gray-300 hover:text-gray-600"><X size={16} /></button>
    </li>
  );
}

/** Choose from the open tasks: late and due today first, then this week, then the inbox. */
function PickDialog({ today, tasks, picked, onPick, onClose }: {
  today: string; tasks: PersonalTask[]; picked: string[]; onPick: (t: PersonalTask) => void; onClose: () => void;
}) {
  const { formatCalendarDate } = useDateFormatters();
  const [q, setQ] = useState('');
  const weekOut = addDays(today, 7);
  const groups = useMemo(() => {
    const open = tasks.filter((t) => canPickForToday(t) && !picked.includes(t.id)
      && (!q.trim() || t.title.toLowerCase().includes(q.trim().toLowerCase())));
    const dayOf = (t: PersonalTask) => {
      const d = deadlineDay(t);
      return t.date && d ? (t.date < d ? t.date : d) : (t.date ?? d);
    };
    const now = open.filter((t) => { const d = dayOf(t); return !!d && d <= today; });
    const soon = open.filter((t) => { const d = dayOf(t); return !!d && d > today && d <= weekOut; })
      .sort((a, b) => (dayOf(a) ?? '').localeCompare(dayOf(b) ?? ''));
    const undated = open.filter((t) => !dayOf(t));
    return [
      { title: 'Late and due today', items: now },
      { title: 'This week', items: soon },
      { title: 'No day yet', items: undated },
    ].filter((g) => g.items.length);
  }, [tasks, picked, q, today, weekOut]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-gray-200 px-4 py-3">
          <h3 className="flex-1 text-base font-semibold text-gray-900">
            Pick for Today&rsquo;s 3 <span className="font-normal text-gray-400">({picked.length} of {MAX_TODAY_PICKS})</span>
          </h3>
          <button type="button" onClick={onClose} aria-label="Close"><X size={18} className="text-gray-400" /></button>
        </div>
        <div className="border-b border-gray-200 px-4 py-2">
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a task"
              className="w-full rounded-lg border border-gray-300 bg-white py-1.5 pl-8 pr-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500" />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {groups.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-500">
              {q ? 'No open task matches that.' : 'No open tasks to pick. Add one with the quick-add box first.'}
            </p>
          ) : groups.map((g) => (
            <div key={g.title} className="mb-3">
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400" data-es>{g.title}</p>
              <ul className="space-y-1.5">
                {g.items.slice(0, 40).map((t) => {
                  const when = whenOf(t, today, formatCalendarDate);
                  return (
                    <li key={t.id}>
                      <button type="button" onClick={() => onPick(t)}
                        className="flex w-full items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-left hover:border-brand-500">
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-800">{t.title}</span>
                        {t.priority === 'high' && <Flag size={12} className="text-red-500" />}
                        {when && <span className={`shrink-0 text-xs ${when.late ? 'font-semibold text-red-600' : 'text-gray-500'}`}>{when.text}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Your day ─────────────────────────────────────────────────────────────────

/**
 * Lets a row on this tab be dragged onto Your day, in the format the
 * Calendar's tray and chips use — so the drop is the grid's own handler,
 * repeating tasks included (they ask how far the move reaches).
 */
function dragToDay(t: PersonalTask) {
  return {
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData(TASK_DRAG_TYPE, t.id);
      if (t.date) e.dataTransfer.setData(OCCURRENCE_DRAG_TYPE, t.date);
      e.dataTransfer.setData('text/plain', t.title);
    },
  };
}

const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

/** Its own key: zooming the day here should not zoom the Calendar tab's week. */
const DAY_ZOOM_KEY = 'ttms.today.zoom';

/**
 * Today as the Calendar tab draws a day: the same TaskWeekGrid with one
 * column, so adding, dragging and stretching behave exactly as they do there.
 * Only the window differs — it opens at the start of the person's shift, with
 * the shift tinted, and is drawn on phones too, since one column fits.
 */
function DayGrid({ today, day, items, onOpen, onAdd, onUpdate, onAskSeries }: {
  today: string; day: PlanningDay | null; items: PersonalTask[];
  onOpen: (t: PersonalTask, on?: string) => void;
  onAdd: (initial: PersonalTaskInput) => void;
  onUpdate: (id: string, input: PersonalTaskInput) => void;
  onAskSeries: (ask: SeriesAsk) => void;
}) {
  // The office clock, as on the Calendar tab, for the red line.
  const [nowMinutes, setNowMinutes] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => { const t = officeNowTime(); setNowMinutes(Number(t.slice(0, 2)) * 60 + Number(t.slice(3))); };
    tick();
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const [zoom, setZoom] = useState(0);
  useEffect(() => {
    try {
      const z = Number(window.localStorage.getItem(DAY_ZOOM_KEY));
      if (Number.isInteger(z) && z > 0 && z <= MAX_ZOOM) setZoom(z);
    } catch { /* private window: 100% it is */ }
  }, []);
  const zoomBy = (by: number) => {
    const next = Math.max(0, Math.min(zoom + by, MAX_ZOOM));
    setZoom(next);
    try { window.localStorage.setItem(DAY_ZOOM_KEY, String(next)); } catch { /* not worth telling anyone */ }
  };

  // Everything on today, repeats included — the Calendar's own rule
  // (occurrencesBetween), so the two never disagree about what is on a day.
  const onToday = useMemo(
    () => items.filter((t) => occurrencesBetween(t, today, today).length > 0).sort(byTime),
    [items, today],
  );
  const timed = onToday.filter((t) => !!t.time).length;

  const shift = day?.shift ?? null;
  const workHours = shift ? { start: toMin(shift.start), end: toMin(shift.end) } : null;
  // Opens an hour before the shift, so the first thing of the day is not on the edge.
  const firstHour = Math.max(0, Math.floor((workHours?.start ?? 8 * 60) / 60) - 1);

  return (
    <section data-tour="timeline" className="rounded-xl border border-gray-200 bg-white">
      <div className="flex items-center gap-2 px-4 pb-2 pt-4">
        <Clock size={16} className="text-brand-600" />
        <h3 className="flex-1 text-base font-semibold text-gray-900"><Bi>Your day</Bi></h3>
        <span className="text-sm text-gray-500">
          {shift ? `${formatTime(shift.start)} – ${formatTime(shift.end)}` : day ? 'Not a working day' : ''}
        </span>
        <div className="flex items-center rounded-lg border border-gray-200">
          <button type="button" onClick={() => zoomBy(-1)} disabled={zoom === 0} aria-label="Zoom out" title="Zoom out"
            className="p-1 text-gray-500 hover:text-gray-800 disabled:opacity-30"><ZoomOut size={14} /></button>
          <span className="w-10 text-center text-[11px] tabular-nums text-gray-500">{ZOOM_STEPS[zoom].label}</span>
          <button type="button" onClick={() => zoomBy(1)} disabled={zoom === MAX_ZOOM} aria-label="Zoom in" title="Zoom in"
            className="p-1 text-gray-500 hover:text-gray-800 disabled:opacity-30"><ZoomIn size={14} /></button>
        </div>
      </div>
      {timed === 0 && (
        <p className="px-4 pb-2 text-sm text-gray-500"><Bi>Nothing with a time today. Click an hour to add an event, or drag a task here from the left.</Bi></p>
      )}
      <div className="border-t border-gray-100">
        <TaskWeekGrid
          days={[today]}
          today={today}
          selected=""
          items={items}
          itemsOn={(d) => (d === today ? onToday : [])}
          extrasOn={() => []}
          untimedChip={(t) => <UntimedChip key={t.id} task={t} today={today} onOpen={onOpen} />}
          onSelect={() => { /* one day: nothing to select */ }}
          onOpen={onOpen}
          onUpdate={onUpdate}
          onAdd={onAdd}
          onAskSeries={onAskSeries}
          nowMinutes={nowMinutes}
          zoom={zoom}
          onPhones
          firstHour={firstHour}
          workHours={workHours}
          windowClass={zoom > 0 ? 'h-[calc(100vh-16rem)] min-h-[30rem]' : 'h-[30rem]'}
        />
      </div>
      <p className="px-4 pb-3 pt-2 text-xs text-gray-500">
        <Bi>Click an empty hour to add an event. Drag to move, pull the bottom edge to make it longer or shorter. Drag tasks here from the left to give them a time.</Bi>
      </p>
    </section>
  );
}

/** Something on today with no time, in the grid's top row. Draggable onto an hour. */
function UntimedChip({ task: t, today, onOpen }: { task: PersonalTask; today: string; onOpen: (t: PersonalTask, on?: string) => void }) {
  const Icon = t.kind === 'event' ? EVENT_ICON[t.eventType] : null;
  const done = t.kind === 'task' && t.status === 'done';
  // As on the Calendar: history and invitations are opened, never moved.
  const movable = !t.fromHistory && !t.invitedBy;
  return (
    <button
      type="button"
      draggable={movable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData(TASK_DRAG_TYPE, t.id);
        e.dataTransfer.setData(OCCURRENCE_DRAG_TYPE, today);
        e.dataTransfer.setData('text/plain', t.title);
      }}
      onClick={(e) => { e.stopPropagation(); onOpen(t, today); }}
      title={t.title}
      className={`flex w-full items-center gap-1 truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium ${
        movable ? 'cursor-grab' : 'cursor-pointer'} ${NOTE_STYLE[t.color].chip} ${done ? 'line-through opacity-60' : ''}`}
    >
      {Icon && <Icon size={10} className="flex-shrink-0" />}
      <span className="truncate">{t.title}</span>
    </button>
  );
}
