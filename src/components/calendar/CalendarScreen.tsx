'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Bell, CalendarClock, Landmark, Layers, ListTodo, Mail, MessageCircle, SlidersHorizontal, User, Users, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useDateFormatters } from '@/lib/useDateFormatters';
import { usePersonalTasks, useTaskHistory } from '@/lib/personalTasks';
import { fetchHolidayOverrides } from '@/lib/attendance';
import { useReminderEmails } from '@/lib/appSettings';
import TaskCalendar from '@/components/tasks/TaskCalendar';
import PlanningPanel from '@/components/planning/PlanningPanel';
import MySharedPlanPanel from '@/components/calendar/MySharedPlanPanel';
import TeamPlans from '@/components/calendar/TeamPlans';
import ScheduleTray from '@/components/calendar/ScheduleTray';
import { PLANNING_CHANGED_EVENT } from '@/types/planning';
import TaskEditor from '@/components/tasks/TaskEditor';
import SeriesChoice, { asksSeries, type SeriesAsk, type SeriesMove } from '@/components/tasks/SeriesChoice';
import { TaskDirectoryProvider } from '@/components/tasks/TaskContacts';
import { useTaskDirectory } from '@/lib/taskContacts';
import { GameFeedback } from '@/components/tasks/TaskGame';
import {
  CelebrationDetail,
  CelebrationReminderPanel,
  KIND_STYLE,
  HOLIDAY_STYLE,
  UpcomingCelebrations,
  useCelebrationCalendar,
} from '@/components/calendar/CelebrationPanels';
import {
  calendarToday, defaultColorFor, duplicateInput, newBlockInput, workTargetOf, type PersonalTask, type PersonalTaskInput,
  type SeriesScope,
} from '@/types/task';
import { NOTE_STYLE } from '@/components/tasks/taskStyle';
import { Bi } from '@/components/spanish/Es';
import {
  HOLIDAY_COUNTRY_LABEL,
  observedHolidaysInYear,
  type Holiday,
  type HolidayCountry,
  type HolidayOverride,
} from '@/types/holidays';
import {
  occurrencesInMonth,
  type CalendarOccurrence,
  type CelebrationKind,
} from '@/types/celebrationCalendar';

/**
 * The Calendar: one page for everybody, with more on it for admin and HR.
 *
 * - Everybody: their own tasks and events (the same list as My tasks, drawn
 *   by date), public holidays in Guatemala and the US, and how their own
 *   reminders reach them.
 * - `people.view` (admin, HR): birthdays and work anniversaries on the same
 *   grid, and the reminder panels that used to be the Celebrations page. The
 *   check here only decides whether to ask; /api/celebration-calendar is
 *   what refuses everybody else. See CelebrationPanels.tsx.
 *
 * - Admins (`plans.viewAll`) and Sales Managers: a Team plans tab — the day
 *   plans their people shared when they finished planning. Copies, never the
 *   lists themselves; see src/types/dayPlan.ts. Everybody sees what they
 *   themselves shared in the "My shared plan" panel.
 *
 * Not Google Calendar: nothing here is read from or sent to Google.
 *
 * **Inside the Planner (`embedded`, step 6, 2026-11-25)** the same calendar
 * is drawn lighter: the layer chips fold into one Layers menu; the side
 * column is the mini month, a tray of tasks with no time to drag onto the
 * calendar, the chosen day, the planning times (back in the column since
 * 2026-11-30 — behind Settings nobody saw them) and (admin, HR) upcoming
 * celebrations; and the other three panels — reminder delivery, my shared
 * plan and the celebration reminder rules — sit behind a Settings button,
 * unchanged.
 * Items open in the side-panel editor. The old Calendar page is untouched.
 */
export default function CalendarScreen({ embedded = false }: {
  /**
   * Shown inside the Planner's Calendar tab: the Planner draws the title and
   * the tabs, so this leaves out its own heading and the link across to My
   * tasks (which is the tab beside it).
   */
  embedded?: boolean;
} = {}) {
  const { can, profile } = useAuth();
  // Whether to offer the tab at all. The route decides what is in it, and
  // refuses a Sales Manager whose team is empty with a sentence saying so.
  const seesTeamPlans = can('plans.viewAll') || profile?.isSalesManager === true;
  const [tab, setTab] = useState<'mine' | 'team'>('mine');
  const { formatCalendarDate } = useDateFormatters();
  const { tasks, settings, columns, colorLabels, game, notices, dismissNotice, saveSettings, error, setError, create, update, changeSeries, reschedule, remove, reload } = usePersonalTasks();
  // `on` is the date it was opened from: which date of a series is being edited.
  const [editing, setEditing] = useState<{ task: PersonalTask | null; on?: string; initial?: PersonalTaskInput; copyOf?: PersonalTask } | null>(null);
  // The "this one, the ones after, or all?" question, from a drag or from the
  // editor. `answered` lets the editor's save wait for it: Cancel goes back
  // to the editor with its changes still there.
  const [seriesAsk, setSeriesAsk] = useState<{ ask: SeriesAsk; answered?: (saved: boolean) => void } | null>(null);
  const [today, setToday] = useState('');
  const [selected, setSelected] = useState('');
  const [picked, setPicked] = useState<CalendarOccurrence | null>(null);
  // Zoomed in, the page drops its width cap so the calendar can grow into
  // the rest of the screen with its side panels still beside it.
  const [zoomed, setZoomed] = useState(false);
  const onZoomChange = useCallback((z: number) => setZoomed(z > 0), []);
  // For the editor's "With" box. The calendar draws no contacts itself, so
  // only an open editor is worth reading the directory for.
  const { people: directory } = useTaskDirectory(!!editing);

  const hr = can('people.view');
  const celebrations = useCelebrationCalendar(hr);

  // Which layers are drawn. All on by default; turning one off is how somebody
  // gets a calendar of just their own week, or HR one of just birthdays.
  const [show, setShow] = useState({ tasks: true, events: true });
  const [layersOpen, setLayersOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [countries, setCountries] = useState<Record<HolidayCountry, boolean>>({ GT: true, US: true });
  const [kinds, setKinds] = useState<Record<CelebrationKind, boolean>>({ birthday: true, anniversary: true });

  useEffect(() => {
    const t = calendarToday();
    setToday(t);
    setSelected(t);
  }, []);

  // HR's changes to the holiday list — a holiday moved to the Monday, a
  // company day off — so this calendar and attendance agree about whether the
  // office was shut. Shown without them if they fail to load: the calculated
  // list is right almost every day of the year.
  const [overrides, setOverrides] = useState<HolidayOverride[]>([]);
  useEffect(() => {
    fetchHolidayOverrides().then((r) => setOverrides(r.overrides)).catch(() => {});
  }, []);

  // Worked out a year at a time and kept, since the grid asks once per square.
  const holidaysByYear = useMemo(() => new Map<number, Map<string, Holiday[]>>(), [overrides]);
  const holidaysOn = useCallback((date: string): Holiday[] => {
    const year = Number(date.slice(0, 4));
    let byDate = holidaysByYear.get(year);
    if (!byDate) {
      byDate = new Map();
      for (const h of observedHolidaysInYear(year, overrides)) {
        byDate.set(h.date, [...(byDate.get(h.date) ?? []), h]);
      }
      holidaysByYear.set(year, byDate);
    }
    return (byDate.get(date) ?? []).filter((h) => countries[h.country]);
  }, [holidaysByYear, overrides, countries]);

  const people = celebrations.data?.people;
  const occurrencesByYear = useMemo(() => new Map<number, Map<string, CalendarOccurrence[]>>(), [people]);
  const celebrationsOn = useCallback((date: string): CalendarOccurrence[] => {
    if (!people) return [];
    const year = Number(date.slice(0, 4));
    let byDate = occurrencesByYear.get(year);
    if (!byDate) {
      byDate = new Map();
      for (let m = 1; m <= 12; m++) {
        for (const o of occurrencesInMonth(people, year, m)) {
          byDate.set(o.date, [...(byDate.get(o.date) ?? []), o]);
        }
      }
      occurrencesByYear.set(year, byDate);
    }
    return (byDate.get(date) ?? []).filter((o) => kinds[o.kind]);
  }, [people, occurrencesByYear, kinds]);

  // What has moved to history is fetched only when the calendar is paged back
  // that far; the list wins where both have something (the day of the move).
  const { history, showRange } = useTaskHistory();
  const items = useMemo(() => {
    const live = tasks ?? [];
    const ids = new Set(live.map((t) => t.id));
    return [...live, ...history.filter((t) => !ids.has(t.id))]
      .filter((t) => (t.kind === 'task' ? show.tasks : show.events));
  }, [tasks, history, show]);

  // What each work block is for, looked up in everything loaded — the layer
  // switches above can hide the tasks without hiding what their blocks are for.
  const allById = useMemo(
    () => new Map([...history, ...(tasks ?? [])].map((t) => [t.id, t])),
    [tasks, history],
  );
  const targetOf = useCallback((t: PersonalTask) => workTargetOf(t, allById), [allById]);

  const save = async (input: PersonalTaskInput) => {
    const task = editing?.task;
    if (task && asksSeries(task) && input.kind === task.kind) {
      const ask = editAsk(task, editing?.on ?? task.date ?? '', input);
      if (!ask) { setEditing(null); return; }
      if (ask !== 'plain') {
        const saved = await new Promise<boolean>((answered) => setSeriesAsk({ ask, answered }));
        if (saved) setEditing(null);
        return;
      }
    }
    if (task) await update(task.id, editedSeriesStart(task, editing?.on, input));
    else await create(input);
    setEditing(null);
  };

  const answerSeries = async (scope: SeriesScope) => {
    const asked = seriesAsk;
    if (!asked) return;
    setSeriesAsk(null);
    await changeSeries(asked.ask.task, scope, asked.ask.move, asked.ask.rest);
    asked.answered?.(true);
  };

  // The company can switch reminder emails off (Settings → General); then
  // the Email tick is hidden and does not count as a way of being reminded.
  const emailsAllowed = useReminderEmails();
  const noChannel = !(settings.email && emailsAllowed !== false) && !settings.chat;

  const chip = (on: boolean, extra: string) =>
    `inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
      on ? extra : 'bg-gray-100 text-gray-400 line-through'
    }`;

  const toolbar = (
    <div className="flex flex-wrap gap-1.5">
      <button type="button" aria-pressed={show.tasks} onClick={() => setShow((s) => ({ ...s, tasks: !s.tasks }))}
        // Each switch is drawn in the colour a new item of its kind starts in
        // (defaultColorFor() and NOTE_STYLE) — change one and change the other.
        className={chip(show.tasks, NOTE_STYLE[defaultColorFor('task')].chip)}>
        <ListTodo size={12} /> My tasks
      </button>
      <button type="button" aria-pressed={show.events} onClick={() => setShow((s) => ({ ...s, events: !s.events }))}
        className={chip(show.events, NOTE_STYLE[defaultColorFor('event')].chip)}>
        <CalendarClock size={12} /> My events
      </button>
      {hr && (['birthday', 'anniversary'] as const).map((kind) => {
        const { Icon, plural } = KIND_STYLE[kind];
        return (
          <button key={kind} type="button" aria-pressed={kinds[kind]}
            onClick={() => { setPicked(null); setKinds((k) => ({ ...k, [kind]: !k[kind] })); }}
            className={chip(kinds[kind], KIND_STYLE[kind].chip)}>
            <Icon size={12} /> {plural}
          </button>
        );
      })}
      {(['GT', 'US'] as const).map((country) => (
        <button key={country} type="button" aria-pressed={countries[country]}
          onClick={() => setCountries((c) => ({ ...c, [country]: !c[country] }))}
          className={chip(countries[country], HOLIDAY_STYLE[country])}>
          <Landmark size={12} /> {HOLIDAY_COUNTRY_LABEL[country]} holidays
        </button>
      ))}
    </div>
  );

  // The Planner's toolbar: the same switches, folded into one menu, beside the
  // button that opens the panels the side column no longer carries.
  const hiddenLayers = [!show.tasks, !show.events, !countries.GT, !countries.US,
    ...(hr ? [!kinds.birthday, !kinds.anniversary] : [])].filter(Boolean).length;
  const plannerToolbar = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative">
        <button type="button" data-tour="cal-layers" aria-expanded={layersOpen} onClick={() => setLayersOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
          <Layers size={14} /> <span data-es>Layers</span>
          {hiddenLayers > 0 && <span className="rounded-full bg-gray-100 px-1.5 text-xs text-gray-600">{hiddenLayers} off</span>}
        </button>
        {layersOpen && (
          <>
            {/* A click anywhere else closes it. */}
            <div className="fixed inset-0 z-30" onClick={() => setLayersOpen(false)} aria-hidden />
            <div className="absolute left-0 z-40 mt-1 w-72 rounded-xl border border-gray-200 bg-white p-3 shadow-lg">
              <p data-es className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Show on the calendar</p>
              {toolbar}
            </div>
          </>
        )}
      </div>
      <button type="button" data-tour="cal-settings" onClick={() => setSettingsOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
        <SlidersHorizontal size={14} /> <span data-es>Settings</span>
      </button>
    </div>
  );

  // A planning slot added from the card lands on this calendar without a reload.
  useEffect(() => {
    window.addEventListener(PLANNING_CHANGED_EVENT, reload);
    return () => window.removeEventListener(PLANNING_CHANGED_EVENT, reload);
  }, [reload]);

  const deliveryPanel = (
    <section className="rounded-xl border border-gray-200 bg-white p-4">
      <h2 data-es className="flex items-center gap-2 text-sm font-semibold text-gray-900">
        <Bell size={15} className="text-brand-600" /> Reminders for my tasks and events
      </h2>
      <p className="mt-1 text-xs text-gray-500">
        <Bi>Set them on each task or event. Only you get them.</Bi>
      </p>
      <p data-es className="mt-3 text-xs font-medium text-gray-700">Send them by</p>
      <div className="mt-2 space-y-1.5">
        {emailsAllowed && (
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={settings.email}
              onChange={(e) => saveSettings({ ...settings, email: e.target.checked })}
              className="rounded border-gray-300 text-brand-600 focus:ring-brand-500" />
            <Mail size={14} className="text-gray-400" /> Email
          </label>
        )}
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={settings.chat}
            onChange={(e) => saveSettings({ ...settings, chat: e.target.checked })}
            className="rounded border-gray-300 text-brand-600 focus:ring-brand-500" />
          <MessageCircle size={14} className="text-gray-400" /> A private chat message
        </label>
      </div>
      {noChannel && (
        <p className="mt-2 text-xs text-amber-700"><Bi>With both off, none of your reminders are sent.</Bi></p>
      )}
    </section>
  );

  const cel = celebrations.data;

  return (
    <div className={`${embedded ? 'px-4 pb-4 pt-2 sm:px-6 sm:pb-6 lg:px-8 lg:pb-8' : 'p-4 sm:p-6 lg:p-8'} ${zoomed ? '' : 'max-w-7xl'}`}>
      <div className="mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {embedded ? <span /> : <h1 className="text-2xl font-bold text-gray-900"><Bi>Calendar</Bi></h1>}
          {seesTeamPlans && (
            <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5">
              {([['mine', 'My calendar', User], ['team', 'Team plans', Users]] as const).map(([id, label, Icon]) => (
                <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
                    tab === id ? 'bg-brand-600 text-white' : 'text-gray-600 hover:bg-gray-50'
                  }`}>
                  <Icon size={14} /> {label}
                </button>
              ))}
            </div>
          )}
        </div>
        {tab === 'team' ? (
          <p className="mt-0.5 text-sm text-gray-500">
            What your {can('plans.viewAll') ? 'people' : 'team'} planned for the day, as each of them shared it when they finished their planning.
          </p>
        ) : (
        <p className="mt-0.5 flex flex-wrap items-center gap-1 text-sm text-gray-500">
          Your own tasks and events, which only you can see — your manager sees only the plan you share — and public holidays.
          {hr && ' Birthdays and work anniversaries are shown to admins and HR only.'}
          {!embedded && (
            <Link data-es href="/dashboard/tasks" className="ml-2 inline-flex items-center gap-1 text-brand-700 hover:underline">
              <ListTodo size={13} /> Open my tasks
            </Link>
          )}
        </p>
        )}
      </div>

      {(error || celebrations.notice) && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <span className="flex-1">{error || celebrations.notice}</span>
          <button type="button" onClick={() => { setError(''); celebrations.setNotice(''); }} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}

      {tab === 'team' && today ? (
        <TeamPlans initialDate={today} />
      ) : tasks === null || !today ? (
        <div className="flex justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-500 border-t-transparent" />
        </div>
      ) : (
        <TaskCalendar
          items={items}
          onRangeChange={showRange}
          columns={columns}
          today={today}
          selected={selected}
          onSelect={(d) => { setSelected(d); if (picked && picked.date !== d) setPicked(null); }}
          onOpen={(task, on) => setEditing({ task, on })}
          onAdd={(initial) => setEditing({ task: null, initial })}
          onUpdate={update}
          onAskSeries={(ask) => setSeriesAsk({ ask })}
          targetOf={targetOf}
          holidaysOn={holidaysOn}
          celebrationsOn={hr && cel ? celebrationsOn : undefined}
          pickedOccurrence={picked}
          onPickOccurrence={hr ? (o) => { setSelected(o.date); setPicked(o); } : undefined}
          toolbar={embedded ? plannerToolbar : toolbar}
          onZoomChange={onZoomChange}
          asideTop={embedded ? (
            <>
              {hr && cel && picked && (
                <CelebrationDetail
                  occurrence={picked}
                  today={cel.today}
                  reminders={cel.reminders}
                  busy={celebrations.busy}
                  formatCalendarDate={formatCalendarDate}
                  onAdd={(leadDays) => celebrations.addReminder(picked, leadDays)}
                  onRemove={celebrations.removeReminder}
                  onClose={() => setPicked(null)}
                />
              )}
              <ScheduleTray tasks={tasks} today={today} onOpen={(task) => setEditing({ task })} />
            </>
          ) : hr && cel && picked ? (
            <CelebrationDetail
              occurrence={picked}
              today={cel.today}
              reminders={cel.reminders}
              busy={celebrations.busy}
              formatCalendarDate={formatCalendarDate}
              onAdd={(leadDays) => celebrations.addReminder(picked, leadDays)}
              onRemove={celebrations.removeReminder}
              onClose={() => setPicked(null)}
            />
          ) : null}
          asideBottom={embedded ? (
            <>
              {/* Planning times stay in sight (asked 2026-11-30): seeing when
                  you plan, and setting it in a click, is the panel's whole
                  job, and tucked into Settings nobody found it. */}
              <PlanningPanel tasks={tasks} />
              {hr && cel && (
                <UpcomingCelebrations
                  data={cel}
                  showing={kinds}
                  formatCalendarDate={formatCalendarDate}
                  onPick={(o) => { setSelected(o.date); setPicked(o); }}
                />
              )}
            </>
          ) : (
            <>
              {deliveryPanel}
              <PlanningPanel tasks={tasks} />
              <MySharedPlanPanel />
              {hr && cel && (
                <>
                  <UpcomingCelebrations
                    data={cel}
                    showing={kinds}
                    formatCalendarDate={formatCalendarDate}
                    onPick={(o) => { setSelected(o.date); setPicked(o); }}
                  />
                  <CelebrationReminderPanel
                    data={cel}
                    busy={celebrations.busy}
                    formatCalendarDate={formatCalendarDate}
                    onSettings={celebrations.updateSettings}
                    onRemove={celebrations.removeReminder}
                  />
                </>
              )}
            </>
          )}
        />
      )}

      <GameFeedback notices={notices} theme={game?.theme ?? 'freight'} onDismiss={dismissNotice} />

      {/* The panels the Planner's side column no longer carries, unchanged. */}
      {embedded && settingsOpen && tasks && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={() => setSettingsOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Calendar settings" onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-gray-200 bg-gray-50 shadow-2xl">
            <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-gray-200 bg-white px-5 py-4">
              <h2 data-es className="flex-1 text-base font-semibold text-gray-900">Calendar settings</h2>
              <button type="button" onClick={() => setSettingsOpen(false)} aria-label="Close" className="rounded-md p-1 text-gray-400 hover:bg-gray-100">
                <X size={18} />
              </button>
            </header>
            <div className="space-y-4 p-4">
              {deliveryPanel}
              <MySharedPlanPanel />
              {hr && cel && (
                <CelebrationReminderPanel
                  data={cel}
                  busy={celebrations.busy}
                  formatCalendarDate={formatCalendarDate}
                  onSettings={celebrations.updateSettings}
                  onRemove={celebrations.removeReminder}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {editing && (
        <TaskDirectoryProvider people={directory}>
        <TaskEditor
          // The Planner's side panel; the old Calendar page keeps the window.
          layout={embedded ? 'panel' : 'dialog'}
          // A copy opening in the original's place must be a fresh dialog.
          key={editing.task?.id ?? (editing.copyOf ? `copy-${editing.copyOf.id}` : 'new')}
          // A date of a series opens on that date, so the editor's date is the
          // one clicked and a change to it moves that date, not the series' start.
          task={editing.task && editing.on && editing.task.kind === 'event' && asksSeries(editing.task)
            ? { ...editing.task, date: editing.on }
            : editing.task}
          initial={editing.initial}
          copyOf={editing.copyOf?.title}
          columns={columns}
          colorLabels={colorLabels}
          noChannel={noChannel}
          playing={!!game?.enabled}
          onSave={save}
          onDelete={editing.task ? () => { remove(editing.task!.id); setEditing(null); } : undefined}
          onDuplicate={editing.task ? () => setEditing({ task: null, initial: duplicateInput(editing.task!), copyOf: editing.task! }) : undefined}
          onReschedule={editing.task ? async (date, time) => {
            await reschedule(editing.task!.id, { date, time });
            setEditing(null);
          } : undefined}
          items={tasks ?? []}
          // Swaps the dialog to a new block for this task (or one of its steps).
          onScheduleBlock={editing.task?.kind === 'task'
            ? (stepId) => setEditing({ task: null, initial: newBlockInput(editing.task!, stepId, today || calendarToday()) })
            : undefined}
          // A new task: add it, then swap the dialog to a block for it. If the
          // add fails the dialog stays open with the error showing.
          onAddAndScheduleBlock={editing.task ? undefined : async (input, _place, stepId) => {
            const made = await create(input);
            if (made && made.kind === 'task') {
              setEditing({ task: null, initial: newBlockInput(made, stepId, today || calendarToday()) });
            }
          }}
          onOpenItem={(t) => setEditing({ task: t })}
          onClose={() => setEditing(null)}
        />
        </TaskDirectoryProvider>
      )}

      {seriesAsk && (
        <SeriesChoice
          ask={seriesAsk.ask}
          onPick={answerSeries}
          onCancel={() => { seriesAsk.answered?.(false); setSeriesAsk(null); }}
        />
      )}
    </div>
  );
}

/** What the editor's save changes on a date of a series, and the question to ask about it. */
const WHEN_KEYS = ['date', 'time', 'endTime'] as const;
const REPEAT_KEYS = ['repeat', 'repeatWeekday', 'repeatNths', 'repeatUntil'] as const;

/**
 * The editor saves the whole form; only what differs from the date that was
 * opened is a change. Null when nothing changed; 'plain' when the save needs
 * no question (a repeating task saved without moving it); otherwise the
 * question, with the move and the rest of the changes split apart.
 */
function editAsk(task: PersonalTask, on: string, input: PersonalTaskInput): SeriesAsk | 'plain' | null {
  const opened: Record<string, unknown> = { ...task, date: on };
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const changed = (Object.keys(input) as (keyof PersonalTaskInput)[]).filter((k) => !same(input[k], opened[k]));
  if (!changed.length) return null;
  const moves = changed.filter((k) => (WHEN_KEYS as readonly string[]).includes(k));
  // A task is one copy at a time: only a move reaches beyond it.
  if (task.kind === 'task' && !moves.length) return 'plain';
  const move: SeriesMove = { date: on };
  if (moves.includes('date')) move.newDate = input.date ?? on;
  if (moves.includes('time')) move.time = input.time ?? null;
  if (moves.includes('endTime')) move.endTime = input.endTime ?? null;
  const rest: PersonalTaskInput = {};
  for (const k of changed) {
    if (!(WHEN_KEYS as readonly string[]).includes(k)) (rest as Record<string, unknown>)[k] = input[k];
  }
  // A change to the repeat itself is a change to the series: there is no
  // "this one" of a pattern.
  const repeatChanged = changed.some((k) => (REPEAT_KEYS as readonly string[]).includes(k));
  const scopes: SeriesScope[] = task.kind === 'task'
    ? ['this', 'following']
    : repeatChanged ? ['following', 'all'] : ['this', 'following', 'all'];
  return { kind: moves.length && changed.length === moves.length ? 'move' : 'edit', task, date: on, move, rest, scopes };
}

/**
 * A save that asks nothing — an event turned into a task, say — still must
 * not make the date it was opened on the series' new start.
 */
function editedSeriesStart(task: PersonalTask, on: string | undefined, input: PersonalTaskInput): PersonalTaskInput {
  if (!on || task.kind !== 'event' || !asksSeries(task) || input.date !== on) return input;
  return { ...input, date: task.date };
}
