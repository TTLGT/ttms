'use client';

import { useEffect, useState } from 'react';
import { Eye, EyeOff, Flame, Lock, Plus, Shield, Volume2, VolumeX, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { usePersonalTasks } from '@/lib/personalTasks';
import { getPlanSuggestions } from '@/lib/dailyPlan';
import { roleSuggestionId, type PlanSuggestion } from '@/types/dailyPlan';
import { sellsLoads } from '@/types/salesDay';
import { useDateFormatters } from '@/lib/useDateFormatters';
import { GameFeedback, GameOptions, RecentXp, Suggestions } from '@/components/tasks/TaskGame';
import { LevelArt } from '@/components/tasks/LevelArt';
import { ROOM_CLASS, roomCss, skinFor, type TaskSkin } from '@/components/tasks/taskSkins';
import { artUrl } from '@/components/tasks/taskSkinArt';
import { cosmeticName } from '@/components/tasks/gameSceneArt';
import { BadgeMedal, COSMETIC_ICON } from '@/components/tasks/BadgeArt';
import { THEME_FONT_VARS } from '@/components/tasks/themeFonts';
import { Bi } from '@/components/spanish/Es';
import { MissionTile } from './GameStrip';
import ChapterMap from './ChapterMap';
import WeeklyRecap from './WeeklyRecap';
import { useGameSounds } from '@/lib/gameSounds';
import { calendarToday, type PersonalTaskInput } from '@/types/task';
import {
  COSMETICS, DAY_BADGES, GAME_LEVELS, GAME_THEMES, HARD_BADGES, MAX_SHIELDS, MILESTONE_BADGES, SUGGESTION_BONUS_XP, TASK_XP,
  TRIVIAL_MISSION_CAP, dayOf, hasCosmetic, levelFor, levelProgress, levelTitle, nextLevelAfter, reachedLevel,
  type CosmeticId, type GameState, type GameTheme, type MissionSet,
} from '@/types/taskGame';

/**
 * The Planner's Missions tab (G1 of the game mode redesign, 2026-11-29): game
 * mode's home. Everything that used to be folded under a button in the Tasks
 * tab's banner — the missions, the side missions, recent XP, badges, the
 * theme and the rules — laid out as a page of its own.
 *
 * Shown only while game mode is on. It reads nothing new: the game state
 * rides on the list the Planner already holds (PersonalTasksProvider), and
 * every change goes through the same saveGameOptions / create as before, so
 * none of the rules in src/types/taskGame.ts moved.
 *
 * The tab's name is "Missions" in every theme (decided 2026-11-29). What is
 * inside — level titles, the scene's unlock — is the theme's.
 */
export default function MissionsTab() {
  const { game, notices, dismissNotice, create, saveGameOptions, error, setError } = usePersonalTasks();

  if (!game) {
    return (
      <div className="flex justify-center py-16">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-500 border-t-transparent" />
      </div>
    );
  }

  const skin = skinFor(game.theme);
  const room = `min-h-full px-4 pb-8 pt-3 sm:px-6 lg:px-8 ${THEME_FONT_VARS} ${skin.themed ? `${ROOM_CLASS} ${skin.body}` : ''}`;

  return (
    <div className={room}>
      {skin.themed && <style>{roomCss(skin)}</style>}
      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError('')} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}

      <WeeklyRecap game={game} />
      <MissionsHeader game={game} skin={skin} onTheme={(theme) => saveGameOptions({ theme })} />
      {/* This month's chapter (G4), right under the level: the month's progress at a glance. */}
      <ChapterMap game={game} skin={skin} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <MissionSection tour="missions-today" heading="Today’s missions" set={game.daily}
            empty="New missions arrive when you next finish or add a task."
            // One swap a day, for an open daily mission (G2). The engine decides what comes back.
            onSwap={game.daily && !game.daily.swapped ? (id) => saveGameOptions({ swap: id }) : undefined}
            swapUsed={!!game.daily?.swapped} />
          <MissionSection tour="missions-week" heading="This week’s missions" set={game.weekly}
            empty="This week’s missions arrive when you next finish or add a task." />
          <SideMissions onAdd={(input) => { create(input); }} />
          <p className="px-1 text-sm text-gray-600">
            <Bi>{`Trivial tasks count toward missions up to ${TRIVIAL_MISSION_CAP} a day. Past that they still earn their own XP.`}</Bi>
          </p>
        </div>

        <div className="min-w-0 space-y-5 self-start">
          <section className="rounded-xl border border-gray-200 bg-white p-4">
            <RecentXp game={game} card />
          </section>
          <section data-tour="missions-rules" className="rounded-xl border border-gray-200 bg-white p-4">
            <GameOptions game={game} onOptions={saveGameOptions} showBadges={false} card />
            <SoundSwitch />
          </section>
        </div>
      </div>

      {/* The Collection is the widest thing on the page — eight items and every
          badge — so it gets the full width under both columns. In the side
          column it was one long list, ran far past the missions, and left the
          cards below it scrolling by alone beside an empty half of the page. */}
      <div className="mt-5">
        <Collection game={game} onToggle={(id, on) => saveGameOptions({ cosmetic: { id, on } })} />
      </div>

      <GameFeedback notices={notices} theme={game.theme} onDismiss={dismissNotice} />
    </div>
  );
}

const fmt = (n: number) => n.toLocaleString('en-US');

/**
 * The top of the page: the theme's artwork with the level, XP, streak and
 * today's XP over it, and the theme picker. Fixed colours, like the banner
 * it grew out of (GameBar) — a dark panel in every app theme.
 */
function MissionsHeader({ game, skin, onTheme }: { game: GameState; skin: TaskSkin; onTheme: (t: GameTheme) => void }) {
  const level = levelFor(game.xp);
  const next = nextLevelAfter(game.xp);
  const progress = levelProgress(game.xp);
  const todayXp = dayOf(game, calendarToday()).xp;
  const chip = 'rounded-full border border-[rgba(255,255,255,0.2)] bg-[rgba(0,0,0,0.3)] px-3 py-1 text-xs font-semibold';

  return (
    <div data-tour="missions-header" className="mb-5 overflow-hidden rounded-xl text-white shadow-lg ring-1 ring-[rgba(255,255,255,0.08)]"
      style={{ backgroundColor: skin.ground }}>
      <div style={{ backgroundImage: artUrl(game.theme), backgroundSize: 'auto 100%', backgroundPosition: 'right center', backgroundRepeat: 'no-repeat' }}>
        <div className="flex min-h-[170px] flex-col justify-center gap-4 px-6 py-5 md:max-w-[64%]">
          <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-[rgba(255,255,255,0.55)]">
            {GAME_THEMES[game.theme].label} · <span data-es>Missions</span>
          </p>
          <div className="flex items-center gap-4">
            <LevelArt level={level.level} theme={game.theme} size={64} color={skin.accent} className="flex-shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <h2 className={`text-3xl font-bold leading-tight ${skin.font}`}>{levelTitle(level.level, game.theme)}</h2>
                <span className="text-sm text-[rgba(255,255,255,0.65)]">Level {level.level}</span>
              </div>
              <div className="mt-2 h-2 max-w-md overflow-hidden rounded-full bg-[rgba(255,255,255,0.14)]" role="progressbar"
                aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Progress to the next level">
                <div className="h-full rounded-full transition-all duration-700" style={{ width: `${progress}%`, background: skin.accent }} />
              </div>
              <p className="mt-1 text-xs text-[rgba(255,255,255,0.65)]">
                {fmt(game.xp)} XP{next ? ` · ${fmt(next.xp - game.xp)} to ${levelTitle(next.level, game.theme)}` : ' · Top level'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`${chip} inline-flex items-center gap-1.5`} title="Working days in a row with something finished">
              <Flame size={14} style={{ color: skin.accent }} /> {game.streak} <span data-es>{game.streak === 1 ? 'day' : 'days'}</span>
            </span>
            {game.rules === 'gentle' && (
              <span className={`${chip} inline-flex items-center gap-1.5`} title="Streak shields: each saves your streak once on a missed working day">
                <Shield size={13} style={{ color: skin.accent }} /> {game.shields}/{MAX_SHIELDS}
              </span>
            )}
            <span className={`${chip} tabular-nums`}><span data-es>Today</span> {todayXp >= 0 ? '+' : ''}{fmt(todayXp)} XP</span>
            <label data-tour="missions-theme" className="ml-auto inline-flex items-center gap-2 text-xs text-[rgba(255,255,255,0.65)]">
              <span data-es>Theme</span>
              <select value={game.theme} onChange={(e) => onTheme(e.target.value as GameTheme)}
                // Dark so the browser draws its own list dark too, to match the banner.
                style={{ colorScheme: 'dark' }}
                className="rounded-md border border-[rgba(255,255,255,0.2)] bg-[rgba(255,255,255,0.08)] px-2 py-1 text-sm text-white">
                {(Object.keys(GAME_THEMES) as GameTheme[]).map((t) => (
                  // Chrome on Windows ignores the select's colour-scheme for the list itself.
                  <option key={t} value={t} style={{ backgroundColor: skin.ground, color: '#ffffff' }}>{GAME_THEMES[t].label}</option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}

function MissionSection({ tour, heading, set, empty, onSwap, swapUsed = false }: {
  tour: string; heading: string; set: MissionSet | null; empty: string;
  onSwap?: (id: string) => void;
  swapUsed?: boolean;
}) {
  // Open ones first: a finished mission stays on show, but its replacement is what to do next.
  const missions = [...(set?.missions ?? [])].sort((a, b) => Number(a.done) - Number(b.done));
  const done = missions.filter((m) => m.done).length;
  return (
    <section data-tour={tour} className="rounded-xl border border-gray-200 bg-white p-4">
      <h3 className="mb-3 flex flex-wrap items-baseline gap-x-2 text-base font-semibold text-gray-900">
        <Bi>{heading}</Bi>
        {missions.length > 0 && <span className="text-sm font-normal text-gray-600">{done} of {missions.length} done</span>}
        {swapUsed && <span className="ml-auto text-sm font-normal text-gray-500"><span data-es>Today’s swap used</span></span>}
      </h3>
      {missions.length === 0 ? (
        <p className="text-sm text-gray-600"><Bi>{empty}</Bi></p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-3">
          {missions.map((m) => <MissionTile key={m.id} m={m} large onSwap={onSwap} />)}
        </ul>
      )}
    </section>
  );
}

/**
 * Side missions (G2): what the planning pop-up would suggest for the
 * person's role right now — their loads, their clients, their queues — from
 * the same route (GET /api/me/planner/suggestions, which checks every load
 * and every queue's permission). Added as a task marked with its kind, so
 * it earns the suggestion bonus and counts for "suggested for your role".
 *
 * Asked for once when the tab opens, never on a timer. Brokers and Sales
 * Managers also keep the hand-written broker ideas underneath.
 */
function SideMissions({ onAdd }: { onAdd: (input: PersonalTaskInput) => void }) {
  const { profile } = useAuth();
  const { tasks } = usePersonalTasks();
  const [found, setFound] = useState<PlanSuggestion[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const [ideas, setIdeas] = useState(false);
  const seller = sellsLoads(profile);

  useEffect(() => {
    let live = true;
    getPlanSuggestions()
      .then((s) => { if (live) setFound(s); })
      .catch(() => { if (live) { setFound([]); setFailed(true); } });
    return () => { live = false; };
  }, []);

  // A load already on one of their open tasks is on their list already — the pop-up's rule.
  const onList = new Set((tasks ?? []).filter((t) => t.status !== 'done').flatMap((t) => t.orders.map((o) => o.id)));
  const list = (found ?? [])
    .filter((s) => !s.order || !onList.has(s.order.id))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 6);
  const worth = TASK_XP.medium + SUGGESTION_BONUS_XP;

  const add = (s: PlanSuggestion) => {
    onAdd({
      kind: 'task', title: s.title, date: calendarToday(),
      suggestionId: roleSuggestionId(s.kind),
      ...(s.order ? { orders: [s.order] } : {}),
    });
    setAdded((a) => [...a, s.id]);
  };

  return (
    <section data-tour="missions-side" className="rounded-xl border border-gray-200 bg-white p-4">
      <h3 className="mb-1 text-base font-semibold text-gray-900"><Bi>Side missions</Bi></h3>
      <p className="mb-3 text-sm text-gray-600"><Bi>{seller
        ? 'Work your role needs today. Add one to your list as a task; finishing it pays extra and counts for your role missions.'
        : 'Work your role needs today. Add one to your list as a task; finishing it pays extra.'}</Bi></p>
      {found === null ? (
        <p className="text-sm text-gray-500"><span data-es>Looking…</span></p>
      ) : list.length === 0 ? (
        <p className="rounded-lg bg-gray-50 px-3 py-3 text-sm text-gray-600">
          <Bi>{failed ? 'Suggestions could not be loaded just now.' : 'Nothing waiting for your role right now.'}</Bi>
        </p>
      ) : (
        <ul className="space-y-1.5">
          {list.map((s) => (
            <li key={s.id} className="flex items-start gap-2 rounded-lg border border-gray-100 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-gray-900">{s.title}</p>
                <p className="text-sm text-gray-600">{s.why} · <span className="font-semibold text-amber-700">+{worth} XP</span></p>
              </div>
              <button type="button" onClick={() => add(s)} disabled={added.includes(s.id)}
                className="inline-flex flex-shrink-0 items-center gap-1 rounded-md bg-brand-600 px-2 py-1 text-sm font-medium text-white hover:bg-brand-700 disabled:bg-gray-200 disabled:text-gray-600">
                {added.includes(s.id) ? <span data-es>Added</span> : <><Plus size={12} /> <span data-es>Add</span></>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {seller && (
        <div className="mt-3 border-t border-gray-100 pt-3">
          <button type="button" onClick={() => setIdeas((v) => !v)} aria-expanded={ideas}
            className="text-sm font-medium text-brand-700 hover:underline">
            <span data-es>{ideas ? 'Hide broker ideas' : 'More ideas for brokers'}</span>
          </button>
          {ideas && <div className="mt-3"><Suggestions onAdd={onAdd} /></div>}
        </div>
      )}
    </section>
  );
}

/**
 * What has been earned and what is still ahead (G3, 2026-11-29). Two parts:
 *
 *  - The track: the eight things for the Today scene, in level order and
 *    named by the theme. Earned ones have a Show/Hide switch — drawing only,
 *    nothing is lost by hiding one. The next one says how far away it is.
 *  - Badges, as medals whose metal is their rank in the family; unearned
 *    ones greyed, with how far along when there is a count to show.
 */
function Collection({ game, onToggle }: { game: GameState; onToggle: (id: CosmeticId, on: boolean) => void }) {
  const { formatDate } = useDateFormatters();
  const earned = new Map(game.badges.map((b) => [b.id, b.at]));
  const reached = reachedLevel(game);
  const nextItem = COSMETICS.find((c) => c.level > reached);
  const nextXp = nextItem ? GAME_LEVELS.find((l) => l.level === nextItem.level)?.xp ?? 0 : 0;
  const counts: Record<string, number> = {
    planned: game.daysPlanned, closed: game.daysClosed, targets: game.targetDays,
    tasks: game.tasksDone, missions: game.missionsDone, streak: game.longestStreak,
  };

  const badges: { id: string; label: string; toGo: string | null }[] = [
    ...MILESTONE_BADGES.map((b) => ({ id: b.id, label: b.label, toGo: `${Math.min(counts[b.kind], b.count)} of ${b.count}` })),
    ...DAY_BADGES.map((b) => ({ id: b.id, label: b.label, toGo: `${Math.min(counts[b.kind], b.count)} of ${b.count}` })),
    // A Hard run's length is not kept as a count, so an unearned Hard badge says only what it takes.
    ...HARD_BADGES.map((b) => ({ id: b.id, label: b.label, toGo: null })),
  ];
  const got = badges.filter((b) => earned.has(b.id)).length;
  const items = COSMETICS.filter((c) => hasCosmetic(game, c.id)).length;

  return (
    <section data-tour="missions-collection" className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="mb-3 flex items-baseline gap-2">
        <h3 className="flex-1 text-base font-semibold text-gray-900"><Bi>Collection</Bi></h3>
        <span className="text-sm text-gray-600">{items} of {COSMETICS.length} · {got} of {badges.length} badges</span>
      </div>

      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500"><Bi>For your Today scene</Bi></p>
      <ol className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {COSMETICS.map((c) => {
          const Icon = COSMETIC_ICON[c.id];
          const have = hasCosmetic(game, c.id);
          const shown = have && !game.cosmeticsOff.includes(c.id);
          const isNext = nextItem?.id === c.id;
          return (
            <li key={c.id} className={`flex items-center gap-2.5 rounded-lg border px-2.5 py-2 ${
              have ? 'border-amber-200 bg-amber-50' : isNext ? 'border-dashed border-amber-300' : 'border-dashed border-gray-200'
            }`}>
              <span className={`inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full ${have ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-500'}`}>
                {have ? <Icon size={15} /> : <Lock size={13} />}
              </span>
              <div className="min-w-0 flex-1 text-sm">
                <p className={`truncate font-medium ${have ? 'text-gray-900' : 'text-gray-600'}`}>{cosmeticName(game.theme, c.id)}</p>
                <p className="text-sm text-gray-600">
                  {have
                    ? (shown ? 'On your Today scene' : 'Hidden')
                    : isNext
                      ? `Level ${c.level} · ${fmt(Math.max(0, nextXp - game.xp))} XP to go`
                      : `Level ${c.level}`}
                </p>
              </div>
              {have && (
                <button type="button" onClick={() => onToggle(c.id, !shown)} aria-pressed={shown}
                  title={shown ? 'Hide it from your Today scene. You keep it.' : 'Show it on your Today scene'}
                  className="inline-flex flex-shrink-0 items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-sm font-medium text-gray-600 hover:bg-gray-50">
                  {shown ? <><EyeOff size={12} /> <span data-es>Hide</span></> : <><Eye size={12} /> <span data-es>Show</span></>}
                </button>
              )}
            </li>
          );
        })}
      </ol>
      <p className="mb-4 text-sm text-gray-600">
        <Bi>Each theme has its own version of every item. What you have earned stays yours, even if your level drops in Hard mode.</Bi>
      </p>

      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500"><Bi>Badges</Bi></p>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
        {badges.map((b) => {
          const at = earned.get(b.id);
          return (
            <li key={b.id} title={at ? `Earned ${formatDate(at)}` : b.toGo ? `${b.toGo} so far` : 'Not earned yet'}
              className={`flex flex-col items-center gap-1 rounded-lg px-2 py-2.5 text-center text-sm ${at ? 'bg-amber-50 text-amber-900' : 'bg-gray-50 text-gray-500'}`}>
              <BadgeMedal id={b.id} earned={!!at} size={38} />
              <span className="font-medium leading-tight">{b.label}</span>
              <span className="text-sm opacity-80">{at ? formatDate(at) : b.toGo ?? (b.id.startsWith('hard') ? 'Hard rules only' : '')}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Sounds, per computer (G5) — see src/lib/gameSounds.ts for why it is not on the account. */
function SoundSwitch() {
  const [on, set] = useGameSounds();
  return (
    <div className="mt-4 flex items-center gap-3 border-t border-gray-100 pt-3">
      <button type="button" onClick={() => set(!on)} aria-pressed={on}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm font-medium ${on ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
        {on ? <Volume2 size={14} /> : <VolumeX size={14} />} <span data-es>{on ? 'Sounds on' : 'Sounds off'}</span>
      </button>
      <p className="text-sm text-gray-600"><Bi>On this computer only.</Bi></p>
    </div>
  );
}
