'use client';

import { ChevronRight, Flame, Target } from 'lucide-react';
import { LevelArt } from '@/components/tasks/LevelArt';
import { skinFor } from '@/components/tasks/taskSkins';
import { Bi } from '@/components/spanish/Es';
import { levelFor, levelProgress, levelTitle, missionDef, type GameState, type MissionProgress } from '@/types/taskGame';

/**
 * Game mode on the Planner outside the Missions tab (G1 of the game mode
 * redesign, 2026-11-29). Two pieces, both drawing only — the numbers are the
 * game state the page already holds, so neither reads anything:
 *
 *  - `GameStrip` — one slim line over the Tasks and Calendar tabs: level, XP,
 *    streak and missions left, opening the Missions tab. It replaced the big
 *    banner the Tasks tab carried, which pushed the tasks half a screen down
 *    and hid the missions behind a fold.
 *  - `TodayMissions` — today's missions under the Today scene, so the page
 *    somebody starts the day on says how to earn XP today.
 *
 * Today has no strip: its scene already carries the level, XP and streak.
 */

const fmt = (n: number) => n.toLocaleString('en-US');

/** Missions dealt and not yet done, today's and this week's. */
export function missionsLeft(game: GameState): number {
  return [...(game.daily?.missions ?? []), ...(game.weekly?.missions ?? [])].filter((m) => !m.done).length;
}

/**
 * The strip. Fixed colours, like the banner and the scene: a dark panel in
 * every app theme, so nothing in it uses the theme-mapped Tailwind families.
 */
export function GameStrip({ game, onOpen }: { game: GameState; onOpen: () => void }) {
  const skin = skinFor(game.theme);
  const level = levelFor(game.xp);
  const progress = levelProgress(game.xp);
  const left = missionsLeft(game);

  return (
    <button type="button" onClick={onOpen} data-tour="game-strip"
      className="mx-4 mt-3 flex w-[calc(100%-2rem)] flex-wrap items-center gap-x-5 gap-y-1.5 rounded-xl px-4 py-2 text-left text-sm text-white shadow-sm ring-1 ring-[rgba(255,255,255,0.08)] hover:brightness-110 sm:mx-6 sm:w-[calc(100%-3rem)] lg:mx-8 lg:w-[calc(100%-4rem)]"
      style={{ backgroundColor: skin.ground }}
      title="Open your missions">
      <span className="flex min-w-[12rem] flex-1 items-center gap-2.5">
        <LevelArt level={level.level} theme={game.theme} size={26} color={skin.accent} className="flex-shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={`truncate font-semibold ${skin.heading}`}>{levelTitle(level.level, game.theme)}</span>
            <span className="flex-shrink-0 text-xs text-[rgba(255,255,255,0.6)]">Level {level.level} · {fmt(game.xp)} XP</span>
          </span>
          <span className="mt-1 block h-1 max-w-[18rem] overflow-hidden rounded-full bg-[rgba(255,255,255,0.15)]" role="progressbar"
            aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Progress to the next level">
            <span className="block h-full rounded-full" style={{ width: `${progress}%`, background: skin.accent }} />
          </span>
        </span>
      </span>
      <span className="inline-flex items-center gap-1" title="Working days in a row with something finished">
        <Flame size={16} style={{ color: skin.accent }} />
        <span className="font-semibold tabular-nums">{game.streak}</span>
        <span className="text-xs text-[rgba(255,255,255,0.6)]" data-es>{game.streak === 1 ? 'day' : 'days'}</span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Target size={15} style={{ color: skin.accent }} />
        <span data-es>{left === 0 ? 'All missions done' : left === 1 ? '1 mission left' : `${left} missions left`}</span>
        <ChevronRight size={15} className="text-[rgba(255,255,255,0.6)]" />
      </span>
    </button>
  );
}

/**
 * Today's missions, under the scene on the Today tab. A plain card in the
 * app's own colours, so it reads as part of the page rather than the scene.
 */
export function TodayMissions({ game, onOpen }: { game: GameState; onOpen: () => void }) {
  const missions = game.daily?.missions ?? [];
  const done = missions.filter((m) => m.done).length;
  return (
    <section data-tour="today-missions" className="mb-5 rounded-xl border border-gray-200 bg-white p-4">
      <div className="mb-3 flex items-center gap-2">
        <Target size={16} className="text-brand-600" />
        <h3 className="flex-1 text-base font-semibold text-gray-900">
          <Bi>Today&rsquo;s missions</Bi>
          {missions.length > 0 && <span className="ml-2 text-sm font-normal text-gray-500">{done} of {missions.length} done</span>}
        </h3>
        <button type="button" onClick={onOpen} className="inline-flex items-center gap-0.5 text-sm font-medium text-brand-700 hover:underline">
          <span data-es>All missions</span> <ChevronRight size={14} />
        </button>
      </div>
      {missions.length === 0 ? (
        <p className="text-sm text-gray-500"><Bi>New missions arrive when you next finish or add a task.</Bi></p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-3">
          {missions.map((m) => <MissionTile key={m.id} m={m} />)}
        </ul>
      )}
    </section>
  );
}

/** One mission as a small tile: what it asks, what it pays, how far along it is. */
export function MissionTile({ m, large = false }: { m: MissionProgress; large?: boolean }) {
  const def = missionDef(m.id);
  if (!def) return null;
  const pct = Math.min(100, Math.round((m.progress / def.target) * 100));
  return (
    <li className={`rounded-lg border px-3 ${large ? 'py-3' : 'py-2.5'} ${m.done ? 'border-green-200 bg-green-50' : 'border-gray-200 bg-white'}`}>
      <div className="flex items-baseline gap-2">
        <span className={`flex-1 font-semibold text-gray-900 ${large ? 'text-base' : 'text-sm'}`}>{def.title}</span>
        <span className={`text-xs font-semibold ${m.done ? 'text-green-700' : 'text-amber-700'}`}>
          {m.done ? <span data-es>Done</span> : `+${def.xp} XP`}
        </span>
      </div>
      <p className="mt-0.5 text-xs text-gray-500">{def.desc}</p>
      <div className="mt-2 flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100">
          <div className={`h-full rounded-full transition-all duration-500 ${m.done ? 'bg-green-500' : 'bg-brand-500'}`} style={{ width: `${pct}%` }} />
        </div>
        <span className="text-[11px] tabular-nums text-gray-500">{Math.min(m.progress, def.target)}/{def.target}</span>
      </div>
    </li>
  );
}
