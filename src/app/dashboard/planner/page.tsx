'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { CalendarDays, HelpCircle, ListTodo, Lock, Sun, Target, Undo2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { PersonalTasksProvider, usePersonalTasks } from '@/lib/personalTasks';
import { choosePlanner, recordTour, tourSeen, usePlanner } from '@/lib/planner';
import TodayTab from '@/components/planner/TodayTab';
import TasksTab from '@/components/planner/TasksTab';
import MissionsTab from '@/components/planner/MissionsTab';
import GameModeSwitch from '@/components/planner/GameModeSwitch';
import { GameStrip } from '@/components/planner/GameStrip';
import GameSetup from '@/components/planner/GameSetup';
import CalendarScreen from '@/components/calendar/CalendarScreen';
import PlannerTour, { CALENDAR_TOUR, GAME_TOUR, TASKS_TOUR, TODAY_TOUR, type TourStep } from '@/components/planner/PlannerTour';
import { BackToOldDialog } from '@/components/planner/PlannerSwitch';
import { Bi } from '@/components/spanish/Es';
import { DAILY_PLAN_OPEN_EVENT, PLAN_NOW_PARAM } from '@/types/dailyPlan';
import type { PlannerTourId } from '@/types/planner';

/**
 * The Planner: My tasks and the Calendar as one page, with Today in front.
 * See src/types/planner.ts for the rollout and the redesign it is step 1 of.
 *
 * `?tab=today|tasks|calendar|missions`. All the tabs share one copy of the
 * list (PersonalTasksProvider), so moving between tabs reads nothing again
 * and a task added on one is on the others at once. Only the open tab is
 * mounted, so a game notice is shown once, not per tab.
 *
 * Missions (G1 of the game mode redesign, 2026-11-29) is game mode's home and
 * is drawn only while game mode is on; an address naming it otherwise opens
 * Today. That is why the header lives inside the provider: the tab bar needs
 * the game state.
 *
 * Open to everybody, like the two pages it joins, and reading only the
 * caller's own list. Who has it is a matter of which pages are drawn, not of
 * access: somebody it has not reached yet is told so and pointed back.
 */

type Tab = 'today' | 'tasks' | 'calendar' | 'missions';

const TABS: { id: Tab; label: string; Icon: typeof Sun }[] = [
  { id: 'today',    label: 'Today',    Icon: Sun },
  { id: 'tasks',    label: 'Tasks',    Icon: ListTodo },
  { id: 'calendar', label: 'Calendar', Icon: CalendarDays },
  // Same name in every theme (decided 2026-11-29).
  { id: 'missions', label: 'Missions', Icon: Target },
];

const isTab = (v: string | null): v is Tab => v === 'today' || v === 'tasks' || v === 'calendar' || v === 'missions';

/** Every tab has a tour. Missions' is game mode's own (`game`). */
const TOURS: Record<Tab, { id: PlannerTourId; steps: TourStep[]; label: string }> = {
  today: { id: 'today', steps: TODAY_TOUR, label: 'Today' },
  tasks: { id: 'tasks', steps: TASKS_TOUR, label: 'Tasks' },
  calendar: { id: 'calendar', steps: CALENDAR_TOUR, label: 'Calendar' },
  missions: { id: 'game', steps: GAME_TOUR, label: 'Missions' },
};

function Planner() {
  const { state, loaded } = usePlanner();
  const [trying, setTrying] = useState(false);

  if (!loaded) return <Spinner />;

  if (!state.on) {
    return (
      <div className="mx-auto max-w-lg p-8 text-center">
        <h1 className="text-2xl font-bold text-gray-900"><Bi>Planner</Bi></h1>
        {state.canSwitch ? (
          <>
            <p className="mt-2 text-sm text-gray-600">
              Your day, tasks and calendar in one place. Same tasks as My tasks — you can go back any time.
            </p>
            <button type="button" disabled={trying}
              onClick={async () => { setTrying(true); try { await choosePlanner('new'); } finally { setTrying(false); } }}
              className="mt-4 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
              Try the new Planner
            </button>
          </>
        ) : (
          <p className="mt-2 text-sm text-gray-600">
            The new Planner isn&rsquo;t switched on for you yet. Your tasks are on{' '}
            <Link href="/dashboard/tasks" className="text-brand-700 hover:underline">My tasks</Link> and the{' '}
            <Link href="/dashboard/calendar" className="text-brand-700 hover:underline">Calendar</Link>.
          </p>
        )}
      </div>
    );
  }

  return (
    <PersonalTasksProvider>
      <PlannerBody canSwitch={state.canSwitch} />
    </PersonalTasksProvider>
  );
}

function PlannerBody({ canSwitch }: { canSwitch: boolean }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const { profile } = useAuth();
  const { tasks, game, saveGameOptions } = usePersonalTasks();
  const playing = !!game?.enabled;
  // The open tab is this page's own state, and the address follows it — not
  // the other way round. Switching through router.replace() made the click a
  // transition, which React drops and restarts whenever another update lands
  // first; with clocks ticking elsewhere on the page the tab could stay put
  // however often it was clicked (reported 2026-11-30). A state change is
  // drawn at once. The address is still kept, so a reload or a shared link
  // opens the same tab, and a link to another tab (`?tab=missions` from the
  // game strip, the 10:00 line) is followed when it arrives.
  const urlTab = params.get('tab');
  const [picked, setPicked] = useState<Tab>(isTab(urlTab) ? urlTab : 'today');
  useEffect(() => { if (isTab(urlTab)) setPicked(urlTab); }, [urlTab]);
  const asked: Tab = picked;
  // Missions exists only while game mode is on. Until the list is in, the
  // game state is not known yet, so the tab waits rather than flashing Today.
  const listLoaded = tasks !== null;
  const tab: Tab = asked === 'missions' && listLoaded && !playing ? 'today' : asked;
  const [goingBack, setGoingBack] = useState(false);
  const [touring, setTouring] = useState(false);
  // G5: switching game mode on opens Missions with the three choices over it.
  const [settingUp, setSettingUp] = useState(false);

  const tour = TOURS[tab];
  // The first visit to a tab starts its tour, once the account's record of
  // tours is in — never before, or it would start again on every computer.
  // Once per visit: the profile refreshes live, and the saved "seen" can
  // arrive a moment after the tour is closed.
  const autoStarted = useRef(new Set<string>());
  useEffect(() => {
    if (!profile || autoStarted.current.has(tour.id)) return;
    if (tab === 'missions' && !playing) return;
    // The setup comes first; the tour starts once it is closed.
    if (settingUp) return;
    if (!tourSeen(profile.preferences?.toursSeen, tour.id)) {
      autoStarted.current.add(tour.id);
      setTouring(true);
    }
  }, [tour, tab, playing, profile, settingUp]);

  // The 10:00 line's link is `/dashboard/planner?plan=1`. From another page
  // the pop-up sees the address change by itself; already on this page the
  // path does not change, so the page tells it.
  const planNow = params.get(PLAN_NOW_PARAM) === '1';
  useEffect(() => {
    if (planNow) window.dispatchEvent(new Event(DAILY_PLAN_OPEN_EVENT));
  }, [planNow]);

  const choose = (t: Tab) => {
    setPicked(t);
    // Keeps Next's own entry in the history state (it merges its internals
    // in), and Next brings useSearchParams() round to the new address.
    window.history.replaceState(window.history.state, '', `${pathname}?tab=${t}`);
  };
  const tabs = TABS.filter((t) => t.id !== 'missions' || playing);

  return (
    <>
      <div className="min-h-full">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8">
          <div>
            <h1 className="text-2xl font-bold text-gray-900"><Bi>Planner</Bi></h1>
            <p className="flex items-center gap-1 text-sm text-gray-500"><Lock size={12} /> <span><Bi>Only you can see your list.</Bi></span></p>
          </div>
          <nav className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5" aria-label="Planner tabs">
            {tabs.map(({ id, label, Icon }) => (
              <button key={id} type="button" aria-pressed={tab === id} onClick={() => choose(id)} data-es={label}
                data-tour={id === 'missions' ? 'missions-tab' : undefined}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
                  tab === id ? 'bg-brand-600 text-white' : 'text-gray-600 hover:bg-gray-50'
                }`}>
                <Icon size={14} /> {label}
              </button>
            ))}
          </nav>
          {/* Beside the tabs rather than on one of them, so it is found from Today too.
              Turning it on opens Missions, so the first thing seen is what it adds. */}
          <GameModeSwitch onTurnedOn={() => { setSettingUp(true); choose('missions'); }} />
          <span className="flex-1" />
          <button type="button" onClick={() => setTouring(true)} title="Show me around this tab"
            aria-label="Show me around this tab"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-brand-500 text-brand-700 hover:bg-brand-50">
            <HelpCircle size={16} />
          </button>
          {canSwitch && (
            <button type="button" onClick={() => setGoingBack(true)}
              className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800">
              <Undo2 size={14} /> Back to the old pages
            </button>
          )}
        </div>

        {/* Today's scene, Tasks' banner and Missions' header already carry the level; Calendar gets the slim strip. */}
        {playing && game && tab === 'calendar' && (
          <GameStrip game={game} onOpen={() => choose('missions')} />
        )}

        {tab === 'today' && <TodayTab onOpenMissions={() => choose('missions')} />}
        {/* The new Tasks tab (step 5). The old My tasks page keeps MyTasksScreen. */}
        {tab === 'tasks' && <TasksTab />}
        {tab === 'calendar' && <CalendarScreen embedded />}
        {tab === 'missions' && (listLoaded ? <MissionsTab /> : <Spinner />)}
      </div>

      {touring && (
        <PlannerTour
          steps={tour.steps}
          label={tour.label}
          onClose={(how) => {
            setTouring(false);
            // A tour nobody saw is not recorded, so it is offered again next visit.
            if (how !== 'nothing') void recordTour(tour.id, how === 'finished');
          }}
        />
      )}
      {settingUp && game?.enabled && (
        <GameSetup game={game} onSave={saveGameOptions} onClose={() => setSettingUp(false)} />
      )}
      {goingBack && <BackToOldDialog tab={tab === 'missions' ? 'tasks' : tab} onClose={() => setGoingBack(false)} />}
    </>
  );
}

function Spinner() {
  return (
    <div className="flex justify-center py-16">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-500 border-t-transparent" />
    </div>
  );
}

export default function PlannerPage() {
  // useSearchParams() suspends on the server render; the boundary is required.
  return (
    <Suspense fallback={<Spinner />}>
      <Planner />
    </Suspense>
  );
}
