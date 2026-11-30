'use client';

import { Flag, Trophy } from 'lucide-react';
import { Bi } from '@/components/spanish/Es';
import type { TaskSkin } from '@/components/tasks/taskSkins';
import { calendarToday } from '@/types/task';
import type { GameState } from '@/types/taskGame';
import {
  CHAPTER_BONUS_XP, CHAPTER_STOPS, CHAPTER_XP_GOAL, chapterOf, chapterStops, chapterTitle, monthLabel,
} from '@/types/gameChapters';

/**
 * This month's chapter on the Missions tab (G4 of the game mode redesign):
 * a winding route of CHAPTER_STOPS stops, the reached part lit in the
 * theme's accent and a marker where the month's XP has got to. Drawing only
 * — the numbers are the chapter the server keeps on the game state.
 *
 * Fixed colours, like the header above it: a dark panel in every app theme.
 * Stop names and the chapter's title are game content and follow the theme;
 * everything else on the card says the same in every theme.
 */

const fmt = (n: number) => n.toLocaleString('en-US');

const VIEW_W = 800;
const VIEW_H = 190;

/** The start and each stop along a gentle S-curve, left to right. */
function points(): { x: number; y: number }[] {
  return Array.from({ length: CHAPTER_STOPS + 1 }, (_, i) => ({
    x: 40 + (i * (VIEW_W - 80)) / CHAPTER_STOPS,
    y: 96 + Math.sin(i * 1.15 + 0.4) * 42,
  }));
}

/** A smooth path through the points (Catmull-Rom as cubic Béziers). */
function pathThrough(p: { x: number; y: number }[]): string {
  let d = `M ${p[0].x} ${p[0].y}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] ?? p[i], b = p[i], c = p[i + 1], e = p[i + 2] ?? c;
    d += ` C ${b.x + (c.x - a.x) / 6} ${b.y + (c.y - a.y) / 6}, ${c.x - (e.x - b.x) / 6} ${c.y - (e.y - b.y) / 6}, ${c.x} ${c.y}`;
  }
  return d;
}

/** Days left in the month, today included. */
function daysLeft(today: string): number {
  const [y, m, d] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate() - d + 1;
}

export default function ChapterMap({ game, skin }: { game: GameState; skin: TaskSkin }) {
  const today = calendarToday();
  const ch = chapterOf(game, today);
  const stops = chapterStops(game.theme, ch.month);
  const pts = points();
  const path = pathThrough(pts);
  const share = Math.min(1, ch.xp / CHAPTER_XP_GOAL);
  // Where the marker sits: between the last stop reached and the next, by XP.
  const seg = Math.min(CHAPTER_STOPS - 1, Math.floor(share * CHAPTER_STOPS));
  const within = share >= 1 ? 1 : share * CHAPTER_STOPS - seg;
  const from = pts[seg], to = pts[seg + 1];
  const marker = { x: from.x + (to.x - from.x) * within, y: from.y + (to.y - from.y) * within };
  const reached = Math.min(CHAPTER_STOPS, Math.floor(share * CHAPTER_STOPS));
  const left = daysLeft(today);
  const recent = game.chaptersDone.slice(-3).reverse();

  return (
    <section data-tour="missions-chapter" className="mb-5 overflow-hidden rounded-xl text-white shadow-md ring-1 ring-[rgba(255,255,255,0.08)]"
      style={{ backgroundColor: skin.ground }}>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-1 px-5 pt-4">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[rgba(255,255,255,0.75)]">
            <span data-es>Chapter</span> · {monthLabel(ch.month)}
          </p>
          <h3 className={`text-xl font-bold ${skin.font}`}>{chapterTitle(game.theme, ch.month)}</h3>
        </div>
        <p className="text-sm text-[rgba(255,255,255,0.85)]">
          {ch.done
            ? `Finished · +${CHAPTER_BONUS_XP} XP earned`
            : `${fmt(ch.xp)} of ${fmt(CHAPTER_XP_GOAL)} XP · ${reached} of ${CHAPTER_STOPS} stops · ${left} ${left === 1 ? 'day' : 'days'} left`}
        </p>
      </div>

      <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="block h-auto w-full" role="img"
        aria-label={`${chapterTitle(game.theme, ch.month)}: ${reached} of ${CHAPTER_STOPS} stops reached`}>
        {/* The whole road, then the part already travelled over it. */}
        <path d={path} fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="6" strokeLinecap="round" />
        <path d={path} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="1.5" strokeDasharray="2 10" strokeLinecap="round" />
        <path d={path} fill="none" stroke={skin.accent} strokeWidth="6" strokeLinecap="round"
          pathLength={1} strokeDasharray={`${share} 1`} />
        {pts.map((p, i) => {
          const hit = i === 0 || i <= reached;
          const last = i === CHAPTER_STOPS;
          const above = i % 2 === 1;
          return (
            <g key={i}>
              <circle cx={p.x} cy={p.y} r={last ? 11 : 8} fill={hit ? skin.accent : '#1f2937'}
                stroke={hit ? '#ffffff' : 'rgba(255,255,255,0.45)'} strokeWidth="2" />
              {last && <text x={p.x} y={p.y + 4} textAnchor="middle" fontSize="13" fontWeight="700" fill={hit ? '#111827' : '#e5e7eb'}>★</text>}
              {i > 0 && (
                <text x={p.x} y={above ? p.y - 18 : p.y + 30} textAnchor="middle" fontSize="16"
                  fill={hit ? '#ffffff' : 'rgba(255,255,255,0.78)'} fontWeight={hit ? 600 : 400}>
                  {stops[i - 1]}
                </text>
              )}
            </g>
          );
        })}
        {/* Where this month's XP has got to. */}
        {!ch.done && (
          <g>
            {/* motion-safe: still for anybody who asked their computer for less motion. */}
            <circle cx={marker.x} cy={marker.y} r="15" fill={skin.accent} opacity="0.3" className="motion-safe:animate-pulse" />
            <circle cx={marker.x} cy={marker.y} r="6" fill="#ffffff" stroke={skin.accent} strokeWidth="3" />
          </g>
        )}
      </svg>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 pb-4 text-sm text-[rgba(255,255,255,0.85)]">
        <span className="inline-flex items-center gap-1.5">
          <Flag size={13} style={{ color: skin.accent }} />
          <Bi>XP you earn this month moves you along. Reaching the last stop pays a bonus.</Bi>
        </span>
        {recent.length > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <Trophy size={13} style={{ color: skin.accent }} />
            {`Finished: ${recent.map((m) => chapterTitle(game.theme, m)).join(', ')}`}
            {game.chaptersDone.length > 3 && ` and ${game.chaptersDone.length - 3} more`}
          </span>
        )}
      </div>
    </section>
  );
}
