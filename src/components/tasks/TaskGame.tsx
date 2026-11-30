'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { PLAIN_SKIN, skinFor, type TaskSkin } from './taskSkins';
import { artUrl } from './taskSkinArt';
import { cosmeticName } from './gameSceneArt';
import { Confetti } from './GameRewards';
import { playGameSound, type GameSound } from '@/lib/gameSounds';
import { CHAPTER_BONUS_XP, CHAPTER_STOPS, CHAPTER_XP_GOAL } from '@/types/gameChapters';
import { LevelArt } from './LevelArt';
import { Award, ChevronDown, ChevronUp, Plus, Shield, Target, Trophy, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useDateFormatters } from '@/lib/useDateFormatters';
import { GAME_MOVED_EVENT, type GameNotice } from '@/lib/personalTasks';
import { BROKER_SUGGESTIONS, suggestionsFor, type BrokerSuggestion } from '@/types/brokerSuggestions';
import {
  GAME_LEVELS,
  GAME_RULES,
  GAME_RULES_LABEL,
  GAME_RULES_TEXT,
  ALL_TARGETS_XP,
  CLOSE_DAY_XP,
  GAME_THEMES,
  MAX_SHIELDS,
  PLAN_XP,
  TAP_XP,
  TAP_XP_CAP,
  COSMETICS,
  badgeLabel,
  cosmeticsAt,
  hasCosmetic,
  STEP_XP,
  SUGGESTION_BONUS_XP,
  TASK_XP,
  TRIVIAL_MISSION_CAP,
  levelFor,
  levelProgress,
  levelTitle,
  missionDef,
  nextLevelAfter,
  type GameLevel,
  type GameRules,
  type GameState,
  type GameTheme,
  type MissionSet,
} from '@/types/taskGame';
import { TASK_DIFFICULTIES, TASK_DIFFICULTY_LABEL, calendarToday, type PersonalTaskInput } from '@/types/task';
import { Bi } from '@/components/spanish/Es';

/**
 * Game mode on My tasks — see src/types/taskGame.ts for the rules.
 *
 * The bar is what is always on screen while it is on; everything else —
 * missions, suggestions, recent XP, the theme — opens under it, so the board
 * stays where it was for somebody who only wants to see the number go up.
 */

const fmt = (n: number) => n.toLocaleString('en-US');

// A section inside a folded panel (the Tasks tab's banner) gets a small label;
// the same section as a card of its own on the Missions tab gets the heading
// every other card there has, or it reads as out of place beside them.
const SMALL_HEADING = 'mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500';
const CARD_HEADING = 'mb-3 text-base font-semibold text-gray-900';

export function GameBar({
  game,
  skin = PLAIN_SKIN,
  onAddSuggestion,
  onOptions,
}: {
  game: GameState;
  skin?: TaskSkin;
  onAddSuggestion: (input: PersonalTaskInput) => void;
  onOptions: (options: { enabled?: boolean; theme?: GameTheme; rules?: GameRules }) => void;
}) {
  const [open, setOpen] = useState(false);
  const level = levelFor(game.xp);
  const next = nextLevelAfter(game.xp);
  const title = levelTitle(level.level, game.theme);
  const openMissions = [...(game.daily?.missions ?? []), ...(game.weekly?.missions ?? [])].filter((m) => !m.done).length;

  const week = game.weekly?.missions ?? [];
  const weekDone = week.filter((m) => m.done).length;
  const progress = levelProgress(game.xp);
  /** Controls on the banner: a translucent white over whatever ground the theme has. */
  const onBanner = 'border border-[rgba(255,255,255,0.2)] bg-[rgba(255,255,255,0.08)] text-white hover:bg-[rgba(255,255,255,0.14)]';

  return (
    <div data-tour="game-bar" className="mb-4">
      {/*
        The banner. Its colours are fixed hex, the same in light and dark
        mode — it is a dark panel in both — so nothing in it uses the
        theme-mapped Tailwind families. The artwork sits on the right at the
        banner's full height; the words stay in the left 60%, where the
        drawing has already faded to the plain ground.
      */}
      <div
        className="overflow-hidden rounded-xl text-white shadow-lg ring-1 ring-[rgba(255,255,255,0.08)]"
        style={{ backgroundColor: skin.ground }}
      >
        <div
          style={game.enabled ? {
            backgroundImage: artUrl(game.theme),
            backgroundSize: 'auto 100%',
            backgroundPosition: 'right center',
            backgroundRepeat: 'no-repeat',
          } : undefined}
        >
          <div className="flex min-h-[156px] flex-col justify-center gap-4 px-6 py-5 md:max-w-[62%]">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-[rgba(255,255,255,0.55)]">
                {GAME_THEMES[game.theme].label} · Game mode
              </p>
              <h2 className={`mt-1 text-3xl font-bold leading-tight ${skin.font}`}>{skin.tagline}</h2>
            </div>
            <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
              <div className="flex min-w-[15rem] flex-1 items-center gap-3">
                {/* The level's own hand-drawn picture for this theme, with no ring round it. */}
                <LevelArt level={level.level} theme={game.theme} size={48} color={skin.accent} className="flex-shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-semibold">{title}</span>
                    <span className="flex-shrink-0 text-xs text-[rgba(255,255,255,0.6)]">Level {level.level}</span>
                  </div>
                  <div
                    className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[rgba(255,255,255,0.14)]"
                    role="progressbar"
                    aria-valuenow={progress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Progress to the next level"
                  >
                    <div className="h-full rounded-full transition-all" style={{ width: `${progress}%`, background: skin.accent }} />
                  </div>
                  <p className="mt-1 text-[11px] text-[rgba(255,255,255,0.6)]">
                    {fmt(game.xp)} XP
                    {next ? ` · ${fmt(next.xp - game.xp)} to ${levelTitle(next.level, game.theme)}` : ' · Top level'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.05)] px-6 py-2.5 text-sm">
          <span className="text-[rgba(255,255,255,0.6)]">
            {week.length > 0 ? `${weekDone} of ${week.length} ${skin.missions.toLowerCase()} done this week` : 'Finish a task to start this week’s ' + skin.missions.toLowerCase()}
          </span>
          <label data-tour="game-theme" className="ml-auto inline-flex items-center gap-2 text-[rgba(255,255,255,0.6)]">
            Theme
            <select
              value={game.theme}
              onChange={(e) => onOptions({ theme: e.target.value as GameTheme })}
              // Dark so the browser draws its own list dark too, to match the banner.
              style={{ colorScheme: 'dark' }}
              className={`rounded-md px-2 py-1 text-sm ${onBanner}`}
            >
              {(Object.keys(GAME_THEMES) as GameTheme[]).map((t) => (
                // The list is drawn by the browser, and Chrome on Windows
                // ignores the select's colour-scheme for it: without these
                // the options are white text on a white list.
                <option key={t} value={t} style={{ backgroundColor: skin.ground, color: '#ffffff' }}>
                  {GAME_THEMES[t].label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            data-tour="game-missions"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-sm ${onBanner}`}
          >
            <Target size={14} /> {skin.missions}
            {openMissions > 0 && (
              <span className="rounded-full px-1.5 text-xs font-semibold" style={{ background: skin.accent, color: skin.ground }}>
                {openMissions}
              </span>
            )}
            {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>

      {open && (
        <div className="mt-2 grid gap-6 rounded-xl border border-gray-200 bg-white px-5 py-4 lg:grid-cols-3">
          <div className="space-y-4">
            <MissionList heading="Today" set={game.daily} />
            <MissionList heading="This week" set={game.weekly} />
          </div>
          <Suggestions onAdd={onAddSuggestion} />
          <div className="space-y-4">
            <RecentXp game={game} />
            <GameOptions game={game} onOptions={onOptions} />
          </div>
        </div>
      )}
    </div>
  );
}

export function MissionList({ heading, set }: { heading: string; set: MissionSet | null }) {
  const missions = set?.missions ?? [];
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{heading}</h3>
      {missions.length === 0 ? (
        <p className="text-sm text-gray-600"><Bi>New missions arrive when you next finish or add a task.</Bi></p>
      ) : (
        <ul className="space-y-2">
          {missions.map((m) => {
            const def = missionDef(m.id);
            if (!def) return null;
            return (
              <li key={m.id} className={m.done ? 'opacity-60' : ''}>
                <div className="flex items-baseline gap-2 text-sm">
                  <span className={`flex-1 font-medium text-gray-900 ${m.done ? 'line-through' : ''}`}>{def.title}</span>
                  <span className="text-sm text-brand-700">+{def.xp} XP</span>
                </div>
                <p className="text-sm text-gray-600">{def.desc}</p>
                <div className="mt-1 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100">
                    <div
                      className={`h-full rounded-full ${m.done ? 'bg-green-500' : 'bg-brand-400'}`}
                      style={{ width: `${Math.round((m.progress / def.target) * 100)}%` }}
                    />
                  </div>
                  <span className="text-sm text-gray-600">{m.progress}/{def.target}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function Suggestions({ onAdd }: { onAdd: (input: PersonalTaskInput) => void }) {
  const { user } = useAuth();
  const [all, setAll] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  // Today's three, read after mount: the date is the office's, and a server
  // render would bake in the day it was built.
  const [today, setToday] = useState('');
  useEffect(() => { setToday(calendarToday()); }, []);

  const list = all ? BROKER_SUGGESTIONS : user && today ? suggestionsFor(user.uid, today) : [];

  const add = (s: BrokerSuggestion) => {
    onAdd({ title: s.title, notes: s.hint, priority: s.priority, difficulty: s.difficulty, suggestionId: s.id, date: today || null });
    setAdded((a) => [...a, s.id]);
  };

  return (
    <section>
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
        {all ? 'Broker task ideas' : 'Suggested for today'}
      </h3>
      <p className="mb-2 text-sm text-gray-600">
        Each is worth its difficulty's XP plus {SUGGESTION_BONUS_XP} bonus, and counts for the &ldquo;suggested&rdquo; missions.
      </p>
      <ul className={`space-y-1.5 ${all ? 'max-h-80 overflow-y-auto pr-1' : ''}`}>
        {list.map((s) => (
          <li key={s.id} className="flex items-start gap-2 rounded-lg border border-gray-100 px-2.5 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-gray-900">{s.title}</p>
              <p className="text-sm text-gray-600">
                {TASK_DIFFICULTY_LABEL[s.difficulty]} · {TASK_XP[s.difficulty] + SUGGESTION_BONUS_XP} XP
              </p>
            </div>
            <button
              type="button"
              onClick={() => add(s)}
              disabled={added.includes(s.id)}
              className="inline-flex flex-shrink-0 items-center gap-1 rounded-md bg-brand-600 px-2 py-1 text-sm font-medium text-white hover:bg-brand-700 disabled:bg-gray-200 disabled:text-gray-600"
            >
              {added.includes(s.id) ? 'Added' : <><Plus size={12} /> Add</>}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => setAll((a) => !a)} className="mt-2 text-sm text-brand-700 hover:underline">
        {all ? 'Show only today\'s three' : `See all ${BROKER_SUGGESTIONS.length} ideas`}
      </button>
    </section>
  );
}

/** `card`: drawn as a card of its own (the Missions tab), with a heading like its neighbours'. */
export function RecentXp({ game, card = false }: { game: GameState; card?: boolean }) {
  const recent = [...game.log].reverse().slice(0, 8);
  return (
    <section>
      <h3 data-es className={card ? CARD_HEADING : SMALL_HEADING}>Recent XP</h3>
      {recent.length === 0 ? (
        <p data-es className="text-sm text-gray-600">Finish a task to earn your first XP.</p>
      ) : (
        <ul className="space-y-1">
          {recent.map((e, i) => (
            <li key={`${e.at}-${i}`} className="flex gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate text-gray-700">{e.label}</span>
              <span className={`font-medium ${e.xp < 0 ? 'text-red-600' : 'text-green-700'}`}>
                {e.xp > 0 ? '+' : ''}{e.xp}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-sm text-gray-600">
        {game.tasksDone} tasks finished · {game.missionsDone} missions · longest streak {game.longestStreak} days
      </p>
    </section>
  );
}

export function GameOptions({
  game,
  onOptions,
  showBadges = true,
  card = false,
}: {
  game: GameState;
  onOptions: (options: { enabled?: boolean; theme?: GameTheme; rules?: GameRules }) => void;
  /** The Planner's Missions tab lists badges in its own Collection, so it leaves them out here. */
  showBadges?: boolean;
  /** Drawn as a card of its own (the Missions tab): headings like its neighbours'. */
  card?: boolean;
}) {
  const { formatCalendarDate } = useDateFormatters();
  const today = calendarToday();
  const pending = game.pendingChange;
  const hardLocked = !!game.hardAgainFrom && game.hardAgainFrom > today;
  return (
    <section>
      {/* Gentle or Hard (2026-11-25): each set of rules said in full before
          it is picked, and a change into or out of Hard said with its day. */}
      <h3 data-es className={card ? CARD_HEADING : SMALL_HEADING}>Rules</h3>
      <div className="grid gap-2">
        {GAME_RULES.map((r) => {
          const on = game.rules === r;
          const waiting = pending?.to === r;
          const locked = r === 'hard' && !on && hardLocked;
          return (
            <div key={r} className={`rounded-lg border p-2.5 ${on ? 'border-brand-500 bg-brand-50/40' : 'border-gray-200'}`}>
              <div className="flex items-center gap-2">
                <span className="flex-1 text-sm font-semibold text-gray-900">
                  <span data-es>{GAME_RULES_LABEL[r]}</span>{on && <span data-es className="ml-1.5 text-sm font-normal text-brand-700">· in force</span>}
                </span>
                {!on && !waiting && (
                  <button type="button" disabled={locked} onClick={() => onOptions({ rules: r })}
                    className="rounded-md border border-gray-300 px-2 py-0.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40">
                    <span data-es>Switch</span>
                  </button>
                )}
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-sm text-gray-600">
                {GAME_RULES_TEXT[r].map((line) => <li key={line}>{line}</li>)}
              </ul>
              {waiting && pending && (
                <p className="mt-1.5 text-sm font-medium text-amber-800">
                  Starts {formatCalendarDate(pending.from)}.{' '}
                  <button type="button" onClick={() => onOptions({ rules: game.rules })} className="underline">Keep {GAME_RULES_LABEL[game.rules]}</button>
                </p>
              )}
              {locked && game.hardAgainFrom && (
                <p className="mt-1.5 text-sm text-gray-600">Can be chosen again from {formatCalendarDate(game.hardAgainFrom)}.</p>
              )}
            </div>
          );
        })}
      </div>
      {game.rules === 'gentle' && (
        <p className="mt-2 flex items-center gap-1.5 text-sm text-gray-600">
          <Shield size={13} className="text-brand-600" /> {game.shields} of {MAX_SHIELDS} streak shields
        </p>
      )}
      {showBadges && game.badges.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {game.badges.map((b) => (
            <span key={b.id} className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-sm font-medium text-amber-800">
              <Award size={11} /> {badgeLabel(b.id)}
            </span>
          ))}
        </div>
      )}

      <h3 data-es className={`mt-5 ${card ? CARD_HEADING : SMALL_HEADING}`}>Your theme</h3>
      <p className="text-sm text-gray-600">
        {GAME_THEMES[game.theme].label}: the look of this page and the name of every level, up to level 30,{' '}
        {levelTitle(GAME_LEVELS.length, game.theme)}. Changing it keeps your XP and level.
      </p>
      <p className="mt-1 text-sm text-gray-600">
        {(() => {
          // The collection (G3): one line saying how much of it is earned and what comes next.
          const have = COSMETICS.filter((c) => hasCosmetic(game, c.id)).length;
          const next = COSMETICS.find((c) => !hasCosmetic(game, c.id));
          return `Collection: ${have} of ${COSMETICS.length} items for your Today scene${
            next ? `. Next at level ${next.level}: ${cosmeticName(game.theme, next.id)}.` : ', all of them.'} Each theme has its own version of every item.`;
        })()}
      </p>
      <details className="mt-3 text-sm text-gray-600">
        <summary data-es className="cursor-pointer">How XP works</summary>
        <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
          <li>Finishing a task, by its difficulty: {TASK_DIFFICULTIES.map((d) => `${TASK_DIFFICULTY_LABEL[d]} ${TASK_XP[d]} XP`).join(', ')}. Priority does not change it. Very hard and Epic tasks count as hard for missions.</li>
          <li>Finished late: 75% up to 3 days late, 50% up to a week, then 25%.</li>
          <li>Each step of a task you tick off: +{STEP_XP} XP. Unticking it takes that back.</li>
          <li>First task or step of each day: +50 XP and your streak grows. Only Monday to Friday count.</li>
          <li>Planning your day in the planning pop-up, once a day: just one thing +{PLAN_XP.one}, your 3 +{PLAN_XP.planned}, the whole day +{PLAN_XP.full}. Closing the day: +{CLOSE_DAY_XP}.</li>
          <li>If you have daily targets: +{TAP_XP} XP for each call, email or referral you tap, up to {TAP_XP_CAP} XP a day, and +{ALL_TARGETS_XP} XP the first time in a day every target is met.</li>
          <li>Missions: every day one for planning your day, one for your work and one for your role (brokers and Sales Managers) or for finishing your Today&rsquo;s 3 (everybody else), and every week a bounty and two more. One swap a day, on the Planner&rsquo;s Missions tab. Trivial tasks count toward missions up to {TRIVIAL_MISSION_CAP} a day.</li>
          <li>Each month is a chapter: the XP you earn that month walks a route of {CHAPTER_STOPS} stops, and reaching the last ({fmt(CHAPTER_XP_GOAL)} XP) pays +{CHAPTER_BONUS_XP} XP. Losing XP in Hard mode never moves you back along it.</li>
          <li>A task added from a suggestion — the planning pop-up&rsquo;s or a side mission — pays +{SUGGESTION_BONUS_XP} XP on top, and for brokers and Sales Managers counts for your role missions.</li>
          <li>Badges for days planned, days closed and days with every target met, under either set of rules.</li>
          <li>Your streak is frozen on weekends, Guatemalan holidays and days you have asked for time off (waiting or approved).</li>
          <li>Reopening a finished task takes back what it earned{game.rules === 'gentle' ? ', but never below the start of your level' : ''}.</li>
          <li>Under Hard only: overdue tasks, a broken streak and Not done cost XP, and losing XP can lose you a level. Under Gentle nothing is charged. See Rules above.</li>
          <li data-es>Only you can see any of this.</li>
        </ul>
      </details>
      {pending?.to === 'off' ? (
        <p className="mt-3 text-sm text-amber-800">
          Game mode turns off {formatCalendarDate(pending.from)}, after today is settled under Hard.{' '}
          <button type="button" onClick={() => onOptions({ enabled: true })} className="underline">Keep it on</button>
        </p>
      ) : (
        <button
          type="button"
          onClick={() => onOptions({ enabled: false })}
          className="mt-3 text-sm text-gray-600 hover:text-red-600"
        >
          {game.rules === 'hard' ? 'Turn game mode off (from the next working day)' : 'Turn game mode off'}
        </button>
      )}
    </section>
  );
}

/**
 * The toasts and the level-up and level-down moments. Rendered on every page
 * that saves tasks, so finishing one from the calendar still says what it was
 * worth.
 */
export function GameFeedback({
  notices,
  theme,
  onDismiss,
}: {
  notices: GameNotice[];
  theme: GameTheme;
  onDismiss: (id: number) => void;
}) {
  const level = notices.find((n) => n.event.kind === 'level');
  const toasts = notices.filter((n) => n.event.kind !== 'level').slice(-4);

  // G5: what is new since the last look gets one sound (the biggest thing in
  // the batch) and, when XP was gained, one number that flies up the screen.
  // Both are extras: the toasts below still say everything.
  const seen = useRef(0);
  const [flies, setFlies] = useState<{ id: number; amount: number }[]>([]);
  useEffect(() => {
    const fresh = notices.filter((n) => n.id > seen.current);
    if (!fresh.length) return;
    seen.current = Math.max(...fresh.map((n) => n.id));
    const evs = fresh.map((n) => n.event);
    const gained = evs.reduce((sum, e) => sum + (e.kind === 'xp' && e.amount > 0 ? e.amount : e.kind === 'mission' ? e.xp : 0), 0);
    const pick = (): GameSound | null => {
      const lv = evs.find((e) => e.kind === 'level');
      if (lv && lv.kind === 'level') return lv.up ? 'level' : 'down';
      if (evs.some((e) => e.kind === 'xp' && e.label.startsWith('Chapter complete'))) return 'chapter';
      if (evs.some((e) => e.kind === 'mission')) return 'mission';
      if (gained > 0) return 'xp';
      if (evs.some((e) => e.kind === 'xp' && e.amount < 0)) return 'loss';
      return null;
    };
    const sound = pick();
    if (sound) playGameSound(sound);
    if (gained > 0) {
      const id = seen.current;
      setFlies((list) => [...list.slice(-2), { id, amount: gained }]);
      window.setTimeout(() => setFlies((list) => list.filter((f) => f.id !== id)), 1400);
    }
  }, [notices]);

  // Each toast goes by itself, oldest first; a level change waits for its button.
  const oldest = toasts[0]?.id;
  useEffect(() => {
    if (oldest === undefined) return;
    const timer = window.setTimeout(() => onDismiss(oldest), 3500);
    return () => window.clearTimeout(timer);
  }, [oldest, onDismiss]);

  return (
    <>
      {flies.map((f) => (
        <div key={f.id} aria-hidden="true"
          className="tt-xp-fly pointer-events-none fixed bottom-24 left-1/2 z-[65] whitespace-nowrap text-4xl font-black text-amber-500 [text-shadow:0_2px_8px_rgba(0,0,0,0.35)]">
          +{fmt(f.amount)} XP
        </div>
      ))}
      <div className="pointer-events-none fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 flex-col items-center gap-2">
        {toasts.map(({ id, event }) => {
          if (event.kind === 'xp') {
            const lost = event.amount < 0;
            return (
              <div
                key={id}
                className={`tt-xp-rise pointer-events-auto rounded-full px-4 py-2 text-sm font-medium shadow-lg ${
                  lost ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-800'
                }`}
              >
                {lost ? '' : '+'}{event.amount} XP · {event.label}
              </div>
            );
          }
          if (event.kind === 'note') {
            return (
              <div key={id} className="pointer-events-auto rounded-full bg-brand-50 px-4 py-2 text-sm font-medium text-brand-800 shadow-lg">
                {event.text}
              </div>
            );
          }
          if (event.kind === 'mission') {
            return (
              <div key={id} className="pointer-events-auto flex items-center gap-2 rounded-full bg-amber-50 px-4 py-2 text-sm font-medium text-amber-800 shadow-lg">
                <Trophy size={14} /> {event.weekly ? 'Weekly' : 'Daily'} mission done: {event.title} · +{event.xp} XP
              </div>
            );
          }
          return null;
        })}
      </div>

      {level && level.event.kind === 'level' && (
        <LevelMoment
          level={GAME_LEVELS[level.event.level - 1]}
          up={level.event.up}
          theme={theme}
          onClose={() => onDismiss(level.id)}
        />
      )}
    </>
  );
}

/**
 * What game mode says about XP earned away from a task save — planning the
 * day, closing it, a tap on today's targets (`GAME_MOVED_EVENT`). Mounted
 * once in the dashboard layout, because the pop-up and the targets counter
 * sit over every page and most pages have no task store to draw them.
 * Above the pop-up's backdrop, so "+40 XP · Planned the day" is seen while
 * the pop-up is still open.
 */
export function GameEventsLayer() {
  const [notices, setNotices] = useState<GameNotice[]>([]);
  const [theme, setTheme] = useState<GameTheme>('freight');
  const next = useRef(0);

  useEffect(() => {
    const onMoved = (e: Event) => {
      const d = (e as CustomEvent<{ game?: GameState; events?: GameNotice['event'][] }>).detail;
      if (d?.game) setTheme(d.game.theme);
      const events = d?.events ?? [];
      if (events.length) setNotices((list) => [...list, ...events.map((event) => ({ id: ++next.current, event }))]);
    };
    window.addEventListener(GAME_MOVED_EVENT, onMoved);
    return () => window.removeEventListener(GAME_MOVED_EVENT, onMoved);
  }, []);

  const dismiss = useCallback((id: number) => setNotices((list) => list.filter((n) => n.id !== id)), []);
  if (!notices.length) return null;
  // A positioned box with a z-index is its own stacking context: everything
  // fixed inside it is drawn at that height, over the pop-up (z-50).
  return <div className="relative z-[60]"><GameFeedback notices={notices} theme={theme} onDismiss={dismiss} /></div>;
}

function LevelMoment({
  level,
  up,
  theme,
  onClose,
}: {
  level: GameLevel;
  up: boolean;
  theme: GameTheme;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const skin = skinFor(theme);
  // G5: a level up is revealed rather than announced — rays turn behind the
  // mark, the mark pops in, the title follows, confetti in the theme's
  // colours. All of it stops under prefers-reduced-motion (globals.css).
  const [fire] = useState(() => (up ? Date.now() : 0));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      {up && <Confetti fire={fire} colors={[skin.accent, '#ffffff', '#fde68a', '#93c5fd']} />}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={up ? 'Level up' : 'Level down'}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm overflow-hidden rounded-2xl bg-white text-center shadow-2xl"
      >
        {/* The theme's banner in miniature: same ground, same drawing, same fixed colours. */}
        <div
          className="relative px-8 pb-6 pt-8 text-white"
          style={{
            backgroundColor: skin.ground,
            backgroundImage: artUrl(theme),
            backgroundSize: 'cover',
            backgroundPosition: 'right center',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="absolute right-3 top-3 rounded p-1 text-[rgba(255,255,255,0.6)] hover:text-white"
          >
            <X size={18} />
          </button>
          <div className="relative mx-auto h-[88px] w-[88px]">
            {up && (
              <span aria-hidden="true" className="tt-level-rays absolute -inset-10 rounded-full opacity-60"
                style={{ background: `repeating-conic-gradient(from 0deg, ${skin.accent}55 0deg 10deg, transparent 10deg 24deg)` }} />
            )}
            <LevelArt level={level.level} theme={theme} size={88} color={up ? skin.accent : '#f87171'}
              className={`relative block ${up ? 'tt-level-pop' : ''}`} />
          </div>
          <p className={`mt-4 text-3xl font-bold ${skin.font} ${up ? 'tt-level-title' : ''}`}>{up ? 'Level up' : 'Level down'}</p>
        </div>
        <div className="px-8 pb-7 pt-5">
          <p className="text-sm text-gray-600">
            {up ? 'You are now' : 'You dropped to'} level {level.level}
          </p>
          <p className="mt-1 text-lg font-semibold text-gray-900">{levelTitle(level.level, theme)}</p>
          {/* A collection item that arrives at this level, the one time it is reached. */}
          {up && cosmeticsAt(level.level).map((id) => (
            <p key={id} className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
              Unlocked: {cosmeticName(theme, id)}, on your Today scene
            </p>
          ))}
          {up && GAME_LEVELS[level.level] && (
            <p className="mt-2 text-xs text-gray-500">
              Next: {levelTitle(level.level + 1, theme)} at {fmt(GAME_LEVELS[level.level].xp)} XP
            </p>
          )}
          <button
            type="button"
            onClick={onClose}
            className={`mt-6 w-full rounded-lg px-4 py-2 text-sm font-medium ${
              up ? skin.button : 'bg-red-600 text-white hover:bg-red-700'
            }`}
          >
            {up ? 'Keep going' : 'Win it back'}
          </button>
        </div>
      </div>
    </div>
  );
}
