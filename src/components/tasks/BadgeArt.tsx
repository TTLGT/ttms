'use client';

import {
  Bird, CalendarCheck, CircleCheck, Flag, Flame, Gift, Lightbulb, MoonStar, PartyPopper, Sparkles, Star, Target, Trophy,
  Wind, Zap, type LucideIcon,
} from 'lucide-react';
import { DAY_BADGES, HARD_BADGES, MILESTONE_BADGES, type CosmeticId } from '@/types/taskGame';

/**
 * Badge medals and collection icons (G3 of the game mode redesign,
 * 2026-11-29). Drawing only: which badge is earned is the game state's.
 *
 * A medal's metal is its rank within its family — bronze, silver, gold,
 * platinum — so "20 days planned" reads as a step up from "5 days planned"
 * without any words. Fixed colours, like the scene: metal looks the same in
 * every app theme. An unearned medal is drawn flat grey.
 */

const METALS = [
  { face: ['#f3c99b', '#b86f32'], ring: '#8a4b1c' }, // bronze
  { face: ['#f1f5f9', '#94a3b8'], ring: '#64748b' }, // silver
  { face: ['#fde68a', '#d97706'], ring: '#92400e' }, // gold
  { face: ['#e0f2fe', '#7dd3fc'], ring: '#0369a1' }, // platinum
] as const;

const FAMILY_ICON: Record<string, LucideIcon> = {
  planned: CalendarCheck, closed: MoonStar, targets: Target, hard: Flame, tasks: CircleCheck, missions: Trophy, streak: Zap,
};

/** Which family a badge is in, and its rank there (0 = first). */
function familyOf(id: string): { family: string; rank: number } {
  const day = DAY_BADGES.find((b) => b.id === id);
  if (day) return { family: day.kind, rank: DAY_BADGES.filter((b) => b.kind === day.kind).indexOf(day) };
  const ms = MILESTONE_BADGES.find((b) => b.id === id);
  if (ms) return { family: ms.kind, rank: MILESTONE_BADGES.filter((b) => b.kind === ms.kind).indexOf(ms) };
  const hard = HARD_BADGES.findIndex((b) => b.id === id);
  return { family: 'hard', rank: Math.max(0, hard) };
}

export function BadgeMedal({ id, earned, size = 44 }: { id: string; earned: boolean; size?: number }) {
  const { family, rank } = familyOf(id);
  const metal = METALS[Math.min(rank, METALS.length - 1)];
  const Icon = FAMILY_ICON[family] ?? Star;
  const grad = `medal-${id}`;
  const face = earned ? metal.face : ['#e5e7eb', '#9ca3af'];
  const ring = earned ? metal.ring : '#9ca3af';
  return (
    <span className="relative inline-flex flex-shrink-0" style={{ width: size, height: size * 1.15 }} aria-hidden>
      <svg viewBox="0 0 40 46" width={size} height={size * 1.15} className="absolute inset-0">
        <defs>
          <linearGradient id={grad} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={face[0]} />
            <stop offset="1" stopColor={face[1]} />
          </linearGradient>
        </defs>
        {/* The ribbon behind. */}
        <path d="M11 26 L6 44 L12 40 L16 45 L19 29 Z" fill={earned ? '#1d4ed8' : '#cbd5e1'} />
        <path d="M29 26 L34 44 L28 40 L24 45 L21 29 Z" fill={earned ? '#b91c1c' : '#cbd5e1'} />
        <circle cx="20" cy="18" r="16" fill={`url(#${grad})`} stroke={ring} strokeWidth="2" />
        <circle cx="20" cy="18" r="12.5" fill="none" stroke="#ffffff" strokeOpacity={earned ? 0.55 : 0.3} strokeWidth="1" />
        {earned && <path d="M9 12 A12 12 0 0 1 20 6" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="2" fill="none" strokeLinecap="round" />}
      </svg>
      <Icon className="absolute" size={size * 0.38} strokeWidth={2.4}
        style={{ left: size * 0.31, top: size * 0.26, color: earned ? ring : '#6b7280' }} />
    </span>
  );
}

/** The icon for each collection item, the same in every theme. */
export const COSMETIC_ICON: Record<CosmeticId, LucideIcon> = {
  flag: Flag, unlock: Gift, trail: Wind, burst: PartyPopper, sky: Sparkles, companion: Bird, lights: Lightbulb, aura: Star,
};
