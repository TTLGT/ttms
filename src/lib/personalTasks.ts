'use client';

import { DAILY_PLAN_CHANGED_EVENT } from '@/types/dailyPlan';
import { createContext, createElement, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { auth } from './firebase';
import {
  DEFAULT_BOARD_COLUMNS,
  DEFAULT_TASK_REMINDER_SETTINGS,
  NEW_TASK_FOR_BLOCK,
  byOrder,
  calendarToday,
  historyCutoff,
  orderBetween,
  type BoardColumn,
  type ColorLabels,
  type TaskColor,
  type PersonalTask,
  type PersonalTaskInput,
  type SeriesScope,
  type TaskReminderSettings,
} from '@/types/task';
import type { CosmeticId, GameEvent, GameRules, GameState, GameTheme } from '@/types/taskGame';
import { DAY_PLAN_SHARED_EVENT } from '@/types/dayPlan';
import { EMPTY_TASK_STREAK, type TaskStreak } from '@/types/taskStreak';
import type { TodayPicks } from '@/types/planner';
import {
  EMPTY_PERIOD_PLANS, PERIOD_PLAN_CHANGED_EVENT, type PeriodKind, type PeriodPlans, type PeriodPriority,
} from '@/types/periodPlan';

/**
 * Browser side of the personal task list, which lives behind /api/me/tasks —
 * see src/types/task.ts for why it is not read direct.
 */

export async function authedFetch<T>(input: string, init: RequestInit = {}): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new Error('You are not signed in.');

  const idToken = await user.getIdToken();
  const res = await fetch(input, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      Authorization: `Bearer ${idToken}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data as T;
}

/** What a save can say back about game mode, on top of the task itself. */
interface GameReply {
  game?: GameState | null;
  events?: GameEvent[];
  /** The plain streak, when the save moved it. */
  streak?: TaskStreak | null;
}

/**
 * Game mode moved somewhere other than a task save — the planning pop-up's
 * answer, a tap on today's targets (step 7). Those sit outside the task
 * store, often over a page that has none, so they announce it: the task
 * store takes the new state (its XP bar moves), and `GameEventsLayer` in the
 * dashboard layout draws what to tell the person. Only the layer draws them,
 * so nothing is said twice.
 */
export const GAME_MOVED_EVENT = 'ttms:game-moved';

export function announceGame(reply: GameReply | null | undefined) {
  if (!reply?.game) return;
  window.dispatchEvent(new CustomEvent(GAME_MOVED_EVENT, { detail: { game: reply.game, events: reply.events ?? [] } }));
}

export async function listMyTasks(): Promise<{
  tasks: PersonalTask[]; settings: TaskReminderSettings; columns: BoardColumn[]; colorLabels: ColorLabels;
  todayPicks: TodayPicks | null;
  periodPlans: PeriodPlans;
} & GameReply> {
  const data = await authedFetch<{
    tasks?: PersonalTask[]; settings?: TaskReminderSettings; columns?: BoardColumn[]; colorLabels?: ColorLabels;
    todayPicks?: TodayPicks | null; periodPlans?: PeriodPlans;
  } & GameReply>('/api/me/tasks');
  return {
    tasks: data.tasks ?? [],
    settings: data.settings ?? DEFAULT_TASK_REMINDER_SETTINGS,
    columns: data.columns ?? DEFAULT_BOARD_COLUMNS,
    colorLabels: data.colorLabels ?? {},
    todayPicks: data.todayPicks ?? null,
    periodPlans: data.periodPlans ?? EMPTY_PERIOD_PLANS,
    game: data.game ?? null,
    events: data.events ?? [],
    streak: data.streak ?? EMPTY_TASK_STREAK,
  };
}

/** The Planner's Today's 3, saved whole — see /api/me/tasks/today. */
export async function saveMyTodayPicks(picks: TodayPicks): Promise<TodayPicks> {
  const data = await authedFetch<{ picks: TodayPicks }>('/api/me/tasks/today', {
    method: 'PUT',
    body: JSON.stringify(picks),
  });
  return data.picks;
}

/**
 * A week or month plan, saved whole (see /api/me/planner/period). Announced,
 * so an open Today tab and the pop-up take the new plans without a reload.
 */
export async function saveMyPeriodPlan(plan: {
  kind: PeriodKind; start: string; priorities: (Pick<PeriodPriority, 'title' | 'done'> & { id?: string })[]; success: string; wentWell: string; inTheWay: string;
}): Promise<PeriodPlans> {
  const data = await authedFetch<{ plans: PeriodPlans }>('/api/me/planner/period', { method: 'PUT', body: JSON.stringify(plan) });
  window.dispatchEvent(new CustomEvent(PERIOD_PLAN_CHANGED_EVENT, { detail: data.plans }));
  return data.plans;
}

/** Tick one priority done, or open it again. */
export async function tickMyPriority(kind: PeriodKind, start: string, id: string, done: boolean): Promise<PeriodPlans> {
  const data = await authedFetch<{ plans: PeriodPlans }>('/api/me/planner/period', {
    method: 'PATCH', body: JSON.stringify({ kind, start, id, done }),
  });
  window.dispatchEvent(new CustomEvent(PERIOD_PLAN_CHANGED_EVENT, { detail: data.plans }));
  return data.plans;
}

/** Save the board's columns. `moved` is how many tasks a hide or a delete stepped back. */
export async function saveMyBoardColumns(columns: BoardColumn[]): Promise<{ columns: BoardColumn[]; moved: number }> {
  return authedFetch('/api/me/tasks/columns', { method: 'PUT', body: JSON.stringify({ columns }) });
}

/** Save the names given to the colours. The whole map: a colour left out goes back to its own name. */
export async function saveMyColorLabels(
  colorLabels: ColorLabels,
): Promise<{ colorLabels: ColorLabels; removed: TaskColor[] }> {
  const data = await authedFetch<{ colorLabels: ColorLabels; removed?: TaskColor[] }>('/api/me/tasks/labels', {
    method: 'PUT',
    body: JSON.stringify({ colorLabels }),
  });
  return { colorLabels: data.colorLabels, removed: data.removed ?? [] };
}

export async function saveMyGameOptions(options: { enabled?: boolean; theme?: GameTheme; rules?: GameRules; swap?: string; cosmetic?: { id: CosmeticId; on: boolean } }): Promise<GameState> {
  const data = await authedFetch<{ game: GameState }>('/api/me/tasks/game', {
    method: 'PUT',
    body: JSON.stringify(options),
  });
  return data.game;
}

export async function saveMyReminderSettings(settings: TaskReminderSettings): Promise<TaskReminderSettings> {
  const data = await authedFetch<{ settings: TaskReminderSettings }>('/api/me/tasks/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
  return data.settings;
}

export async function createMyTask(input: PersonalTaskInput): Promise<{ task: PersonalTask } & GameReply> {
  return authedFetch('/api/me/tasks', { method: 'POST', body: JSON.stringify(input) });
}

/**
 * `next` is the copy a repeating task made when this save finished it;
 * `blocks` are work blocks the save re-pointed (see WorkLink).
 */
export async function updateMyTask(
  id: string,
  input: PersonalTaskInput,
  /** A repeating task moved on the calendar: how far the move reaches. See SeriesScope. */
  moveScope?: 'this' | 'following',
): Promise<{ task: PersonalTask; next?: PersonalTask | null; blocks?: PersonalTask[]; sharedPlan?: string | null } & GameReply> {
  const reply = await authedFetch<{ task: PersonalTask; next?: PersonalTask | null; blocks?: PersonalTask[]; sharedPlan?: string | null } & GameReply>(
    `/api/me/tasks/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(moveScope ? { ...input, moveScope } : input) },
  );
  // Finishing a planning slot shared a day's plan (src/types/dayPlan.ts).
  // Announced here, the one door every tick goes through — board, table,
  // calendar, editor — so the notice and the Calendar panel hear of it.
  if (reply.sharedPlan) {
    window.dispatchEvent(new CustomEvent(DAY_PLAN_SHARED_EVENT, { detail: reply.sharedPlan }));
  }
  return reply;
}

/** Take one date out of a repeating event as an event of its own. See /api/me/tasks/{id}/detach. */
export async function detachMyOccurrence(
  id: string,
  input: { date: string; newDate?: string; time?: string | null; endTime?: string | null },
): Promise<{ series: PersonalTask; event: PersonalTask }> {
  return authedFetch(`/api/me/tasks/${encodeURIComponent(id)}/detach`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/**
 * Move one date of a repeating event with the rest of its series — "this and
 * following" or "all". `event` is the new series a "following" split made;
 * null when the series itself was shifted. See /api/me/tasks/{id}/series.
 */
export async function moveMySeries(
  id: string,
  scope: 'following' | 'all',
  input: { date: string; newDate?: string; time?: string | null; endTime?: string | null },
): Promise<{ series: PersonalTask; event: PersonalTask | null }> {
  return authedFetch(`/api/me/tasks/${encodeURIComponent(id)}/series`, {
    method: 'POST',
    body: JSON.stringify({ ...input, scope }),
  });
}

/** The caller's history for some days (at most two months), read-only. See PERSONAL_TASK_HISTORY. */
export async function fetchMyHistory(from: string, to: string): Promise<PersonalTask[]> {
  const data = await authedFetch<{ tasks?: PersonalTask[] }>(
    `/api/me/tasks/history?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  return (data.tasks ?? []).map((t) => ({ ...t, fromHistory: true }));
}

/**
 * History for whatever days a page is showing, fetched a month at a time and
 * only for months that begin before the cutoff — so a calendar on this month
 * never reads history at all. Each month is asked once per page visit.
 */
export function useTaskHistory() {
  const [history, setHistory] = useState<PersonalTask[]>([]);
  const asked = useRef(new Set<string>());

  const showRange = useCallback((from: string, to: string) => {
    if (!from || !to) return;
    const cutoff = historyCutoff(calendarToday());
    if (from >= cutoff) return;
    let [y, m] = from.split('-').map(Number);
    const [ty, tm] = to.split('-').map(Number);
    while (y < ty || (y === ty && m <= tm)) {
      const first = `${y}-${String(m).padStart(2, '0')}-01`;
      const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      if (first < cutoff && !asked.current.has(first)) {
        asked.current.add(first);
        fetchMyHistory(first, last)
          .then((got) => setHistory((h) => [...h.filter((t) => !got.some((g) => g.id === t.id)), ...got]))
          // Not there is the same as nothing there: the month can be asked again next visit.
          .catch(() => asked.current.delete(first));
      }
      if (m === 12) { y++; m = 1; } else m++;
    }
  }, []);

  return { history, showRange };
}

export async function deleteMyTask(id: string): Promise<void> {
  await authedFetch(`/api/me/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Takes finished tasks off My tasks; they stay on the calendar. Returns the ids. */
export async function clearMyDoneTasks(): Promise<string[]> {
  const data = await authedFetch<{ archived: string[] }>('/api/me/tasks?status=done', { method: 'DELETE' });
  return data.archived;
}

/** Move an open task to another day, leaving it on the old one marked Rescheduled. */
export async function rescheduleMyTask(
  id: string,
  input: { date: string; time?: string | null },
): Promise<{ task: PersonalTask; copy: PersonalTask; blocks?: PersonalTask[] }> {
  return authedFetch(`/api/me/tasks/${encodeURIComponent(id)}/reschedule`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** The whole queue, in its new order. */
export async function rankMyQueue(ids: string[]): Promise<void> {
  await authedFetch('/api/me/tasks/queue', { method: 'PUT', body: JSON.stringify({ ids }) });
}

export async function reorderMyTasks(ids: string[]): Promise<void> {
  await authedFetch('/api/me/tasks/reorder', { method: 'POST', body: JSON.stringify({ ids }) });
}

/** A game event with an id, so the screen can show and dismiss each one. */
export interface GameNotice {
  id: number;
  event: GameEvent;
}

/**
 * The list, and every change to it, for one page.
 *
 * Changes are drawn first and saved second, so a card lands where it was
 * dropped the moment it is dropped. A save that fails puts the list back the
 * way the server has it and says why — a card that silently jumps back is
 * worse than one that says it could not move.
 *
 * XP is the exception: it is never guessed in the browser. The server works
 * it out with the save and the number on screen is the one it sends back.
 */
function usePersonalTasksStore(enabled: boolean) {
  const [tasks, setTasks] = useState<PersonalTask[] | null>(null);
  const [error, setError] = useState('');
  const [settings, setSettings] = useState<TaskReminderSettings>(DEFAULT_TASK_REMINDER_SETTINGS);
  const [columns, setColumns] = useState<BoardColumn[]>(DEFAULT_BOARD_COLUMNS);
  const [colorLabels, setColorLabels] = useState<ColorLabels>({});
  const [game, setGame] = useState<GameState | null>(null);
  const [notices, setNotices] = useState<GameNotice[]>([]);
  const [streak, setStreak] = useState<TaskStreak>(EMPTY_TASK_STREAK);
  const [todayPicks, setTodayPicks] = useState<TodayPicks | null>(null);
  const [periodPlans, setPeriodPlans] = useState<PeriodPlans>(EMPTY_PERIOD_PLANS);
  const noticeId = useRef(0);

  const takeGame = useCallback((reply: GameReply) => {
    if (reply.game) setGame(reply.game);
    if (reply.streak) setStreak(reply.streak);
    const events = reply.events ?? [];
    if (events.length) {
      setNotices((list) => [...list, ...events.map((event) => ({ id: ++noticeId.current, event }))]);
    }
  }, []);

  const dismissNotice = useCallback((id: number) => {
    setNotices((list) => list.filter((n) => n.id !== id));
  }, []);

  const reload = useCallback(async () => {
    try {
      const data = await listMyTasks();
      setTasks(data.tasks);
      setSettings(data.settings);
      setColumns(data.columns);
      setColorLabels(data.colorLabels);
      setTodayPicks(data.todayPicks);
      setPeriodPlans(data.periodPlans);
      takeGame(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your list');
      setTasks((t) => t ?? []);
    }
  }, [takeGame]);

  useEffect(() => { if (enabled) reload(); }, [reload, enabled]);

  // XP earned outside this store (the pop-up, a tap): the bar moves, and the
  // dashboard layout's GameEventsLayer says what it was for.
  useEffect(() => {
    if (!enabled) return;
    const onMoved = (e: Event) => {
      const game = (e as CustomEvent<{ game?: GameState }>).detail?.game;
      if (game) setGame(game);
    };
    window.addEventListener(GAME_MOVED_EVENT, onMoved);
    return () => window.removeEventListener(GAME_MOVED_EVENT, onMoved);
  }, [enabled]);

  // The planning pop-up saves through the same routes but outside this store
  // (it sits in the dashboard layout, over whatever page is open), so a list
  // already on screen reads itself again once the pop-up has made a plan.
  useEffect(() => {
    if (!enabled) return;
    const onChange = () => { void reload(); };
    window.addEventListener(DAILY_PLAN_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(DAILY_PLAN_CHANGED_EVENT, onChange);
  }, [reload, enabled]);

  // A week or month plan saved anywhere carries the new plans with it: taken
  // as they are, with no second read of the list.
  useEffect(() => {
    if (!enabled) return;
    const onPlans = (e: Event) => { const d = (e as CustomEvent<PeriodPlans>).detail; if (d) setPeriodPlans(d); };
    window.addEventListener(PERIOD_PLAN_CHANGED_EVENT, onPlans);
    return () => window.removeEventListener(PERIOD_PLAN_CHANGED_EVENT, onPlans);
  }, [enabled]);

  const fail = useCallback((e: unknown, what: string) => {
    setError(e instanceof Error ? e.message : what);
    reload();
  }, [reload]);

  /** A save's answer: the task as stored, the next copy of a repeating one, its re-pointed blocks, and the game. */
  const took = useCallback((reply: Awaited<ReturnType<typeof updateMyTask>>) => {
    const changed = new Map([reply.task, ...(reply.blocks ?? [])].map((t) => [t.id, t]));
    setTasks((list) => {
      const out = (list ?? []).map((t) => changed.get(t.id) ?? t);
      return reply.next && !out.some((t) => t.id === reply.next!.id) ? [...out, reply.next] : out;
    });
    takeGame(reply);
  }, [takeGame]);

  const create = useCallback(async (input: PersonalTaskInput) => {
    setError('');
    try {
      // "A new task with this title" in a block's Work-on box: the task is
      // made first, in To do, and the block is then saved pointing at it.
      if (input.workFor?.taskId === NEW_TASK_FOR_BLOCK) {
        const made = await createMyTask({ kind: 'task', title: input.title, color: input.color });
        setTasks((list) => [...(list ?? []), made.task]);
        takeGame(made);
        input = { ...input, workFor: { taskId: made.task.id, stepId: null } };
      }
      const reply = await createMyTask(input);
      setTasks((list) => [...(list ?? []), reply.task]);
      takeGame(reply);
      return reply.task;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add that');
      return null;
    }
  }, [takeGame]);

  const update = useCallback(async (id: string, input: PersonalTaskInput) => {
    setError('');
    setTasks((list) => (list ?? []).map((t) => (t.id === id ? { ...t, ...input } : t)));
    try {
      took(await updateMyTask(id, input));
    } catch (e) {
      fail(e, 'Could not save that');
    }
  }, [fail, took]);

  /** Not drawn first: the new event's id comes from the server, so the answer is drawn instead. */
  const detach = useCallback(async (
    id: string,
    input: { date: string; newDate?: string; time?: string | null; endTime?: string | null },
  ) => {
    setError('');
    try {
      const { series, event } = await detachMyOccurrence(id, input);
      setTasks((list) => [...(list ?? []).map((t) => (t.id === series.id ? series : t)), event]);
    } catch (e) {
      fail(e, 'Could not move that date');
    }
  }, [fail]);

  /**
   * Carry out the answer to SeriesChoice: one date of a repeating item moved
   * (and, from the editor, anything else changed with it) as far as `scope`
   * reaches. The move goes first, through the route for that answer; the rest
   * is then an ordinary save on whichever item now stands for that date — the
   * separate event, the new series, or the series itself — so every check a
   * save has applies to it.
   */
  const changeSeries = useCallback(async (
    task: PersonalTask,
    scope: SeriesScope,
    move: { date: string; newDate?: string; time?: string | null; endTime?: string | null },
    rest: PersonalTaskInput = {},
  ) => {
    setError('');
    const when: PersonalTaskInput = {
      ...(move.newDate !== undefined ? { date: move.newDate } : {}),
      ...(move.time !== undefined ? { time: move.time } : {}),
      ...(move.endTime !== undefined ? { endTime: move.endTime } : {}),
    };
    try {
      if (task.kind === 'task') {
        // A task is one copy at a time: an ordinary save that says whether its
        // pattern goes with it. "All" is never offered for one.
        const input = { ...rest, ...when };
        setTasks((list) => (list ?? []).map((t) => (t.id === task.id ? { ...t, ...input } : t)));
        took(await updateMyTask(task.id, input, scope === 'this' ? 'this' : 'following'));
        return;
      }
      const moves = Object.keys(when).length > 0;
      let target = task.id;
      if (scope === 'this') {
        // Taken out even when only the details changed: a date of a series
        // cannot have a title of its own while it is still in it.
        const { series, event } = await detachMyOccurrence(task.id, move);
        setTasks((list) => [...(list ?? []).map((t) => (t.id === series.id ? series : t)), event]);
        target = event.id;
      } else if (moves || (scope === 'following' && move.date !== task.date)) {
        const { series, event } = await moveMySeries(task.id, scope, move);
        setTasks((list) => [...(list ?? []).map((t) => (t.id === series.id ? series : t)), ...(event ? [event] : [])]);
        target = event?.id ?? series.id;
      }
      if (Object.keys(rest).length) took(await updateMyTask(target, rest));
    } catch (e) {
      fail(e, 'Could not change that');
    }
  }, [fail, took]);

  const reschedule = useCallback(async (id: string, input: { date: string; time?: string | null }) => {
    setError('');
    try {
      const { task, copy, blocks = [] } = await rescheduleMyTask(id, input);
      const changed = new Map([task, ...blocks].map((t) => [t.id, t]));
      setTasks((list) => [...(list ?? []).map((t) => changed.get(t.id) ?? t), copy]);
      return copy;
    } catch (e) {
      fail(e, 'Could not reschedule that');
      return null;
    }
  }, [fail]);

  const remove = useCallback(async (id: string) => {
    setError('');
    // A task's work blocks are deleted with it, server-side; drawn gone at once.
    setTasks((list) => (list ?? []).filter((t) => t.id !== id && t.workFor?.taskId !== id));
    try {
      await deleteMyTask(id);
    } catch (e) {
      fail(e, 'Could not delete that');
    }
  }, [fail]);

  const clearDone = useCallback(async () => {
    setError('');
    try {
      const gone = new Set(await clearMyDoneTasks());
      setTasks((list) => (list ?? []).map((t) => (gone.has(t.id) ? { ...t, archived: true } : t)));
    } catch (e) {
      fail(e, 'Could not clear finished tasks');
    }
  }, [fail]);

  /**
   * Put `id` into `group` just before `beforeId` (or at the end when null).
   * `group` is the column it is dropped in, already sorted and without the
   * card being moved; `patch` carries the status change for a board drop.
   * One write normally, a renumbering of the group when the gap has closed.
   */
  const move = useCallback(async (
    id: string,
    group: PersonalTask[],
    beforeId: string | null,
    patch: PersonalTaskInput = {},
  ) => {
    const others = group.filter((t) => t.id !== id).sort(byOrder);
    const at = beforeId ? others.findIndex((t) => t.id === beforeId) : others.length;
    const index = at < 0 ? others.length : at;
    const before = index > 0 ? others[index - 1].order : null;
    const after  = index < others.length ? others[index].order : null;
    const order  = orderBetween(before, after);

    if (order !== null) {
      await update(id, { ...patch, order });
      return;
    }

    const ids = [...others.slice(0, index).map((t) => t.id), id, ...others.slice(index).map((t) => t.id)];
    setError('');
    setTasks((list) => (list ?? []).map((t) => {
      const i = ids.indexOf(t.id);
      if (i < 0) return t;
      return { ...t, ...(t.id === id ? patch : {}), order: (i + 1) * 1000 };
    }));
    try {
      if (Object.keys(patch).length) took(await updateMyTask(id, patch));
      await reorderMyTasks(ids);
    } catch (e) {
      fail(e, 'Could not move that');
    }
  }, [update, fail, took]);

  /** The whole open queue in its new order: each gets its position as its place. Drawn first. */
  const rankQueue = useCallback(async (ids: string[]) => {
    setError('');
    const rank = new Map(ids.map((id, i) => [id, i + 1]));
    setTasks((list) => (list ?? []).map((t) => (rank.has(t.id) ? { ...t, rank: rank.get(t.id)! } : t)));
    try {
      await rankMyQueue(ids);
    } catch (e) {
      fail(e, 'Could not reorder your queue');
    }
  }, [fail]);

  const saveSettings = useCallback(async (next: TaskReminderSettings) => {
    setError('');
    setSettings(next);
    try {
      setSettings(await saveMyReminderSettings(next));
    } catch (e) {
      fail(e, 'Could not save your reminder settings');
    }
  }, [fail]);

  /**
   * Drawn first like everything else. A hide or a delete moves tasks on the
   * server, so the list is read again whenever any were — the browser does
   * not try to work out the same moves a second time.
   */
  const saveColumns = useCallback(async (next: BoardColumn[]) => {
    setError('');
    setColumns(next);
    try {
      const saved = await saveMyBoardColumns(next);
      setColumns(saved.columns);
      if (saved.moved > 0) await reload();
    } catch (e) {
      fail(e, 'Could not save your columns');
    }
  }, [fail, reload]);

  const saveColorLabels = useCallback(async (next: ColorLabels) => {
    setError('');
    setColorLabels(next);
    try {
      const saved = await saveMyColorLabels(next);
      setColorLabels(saved.colorLabels);
      // A removed colour's tasks went to yellow on the server; follow suit
      // here rather than read the whole list again.
      if (saved.removed.length) {
        setTasks((ts) => ts && ts.map((t) => (saved.removed.includes(t.color) ? { ...t, color: 'yellow' } : t)));
      }
    } catch (e) {
      fail(e, 'Could not save your colour names');
    }
  }, [fail]);

  const saveGameOptions = useCallback(async (options: { enabled?: boolean; theme?: GameTheme; rules?: GameRules; swap?: string; cosmetic?: { id: CosmeticId; on: boolean } }) => {
    setError('');
    if (options.theme) setGame((g) => (g ? { ...g, theme: options.theme! } : g));
    try {
      setGame(await saveMyGameOptions(options));
    } catch (e) {
      fail(e, 'Could not save game mode');
    }
  }, [fail]);

  /** Drawn first, like a board drop; a refusal puts the server's answer back. */
  const saveTodayPicks = useCallback(async (next: TodayPicks) => {
    setError('');
    setTodayPicks(next);
    try {
      setTodayPicks(await saveMyTodayPicks(next));
    } catch (e) {
      fail(e, "Could not save Today's 3");
    }
  }, [fail]);

  return {
    todayPicks, saveTodayPicks, periodPlans,
    tasks, settings, columns, colorLabels, game, streak, notices, error, setError, reload,
    create, update, detach, changeSeries, reschedule, remove, clearDone, move, rankQueue, saveSettings, saveColumns, saveColorLabels, saveGameOptions, dismissNotice,
  };
}

type PersonalTasksStore = ReturnType<typeof usePersonalTasksStore>;

const SharedTasks = createContext<PersonalTasksStore | null>(null);

/**
 * One copy of the list for a page that shows it several ways at once — the
 * Planner's Today, Tasks and Calendar tabs. Without it each tab would read
 * the whole list again on opening (up to MAX_TASKS_PER_PERSON reads), and a
 * task added on Today would be missing from Tasks until a reload.
 */
export function PersonalTasksProvider({ children }: { children: ReactNode }) {
  const store = usePersonalTasksStore(true);
  return createElement(SharedTasks.Provider, { value: store }, children);
}

/** The caller's list: the page's shared copy inside a PersonalTasksProvider, else one of its own. */
export function usePersonalTasks(): PersonalTasksStore {
  const shared = useContext(SharedTasks);
  // Always called, so the hook order never changes; it loads nothing when a shared copy exists.
  const own = usePersonalTasksStore(!shared);
  return shared ?? own;
}
