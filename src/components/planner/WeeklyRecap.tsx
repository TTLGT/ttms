'use client';

import { useEffect, useState } from 'react';
import { CalendarCheck, CircleCheck, Sparkles, Trophy, X } from 'lucide-react';
import { Bi } from '@/components/spanish/Es';
import { calendarToday } from '@/types/task';
import { addDays, weekStartOf, type GameState } from '@/types/taskGame';

/**
 * Last week, told once at the start of this one (G5 of the game mode
 * redesign). The totals are the game state's `lastWeek`, closed by the
 * engine on the first save of the new week; this only draws them.
 *
 * Shown only when that week is the one just gone — somebody back from two
 * weeks off is not told about a week a month ago — and only until closed,
 * per browser (localStorage), like the other passing cards. Nothing is
 * recorded about who read it.
 */

const SEEN_KEY = 'ttms.game.recapSeen';
const fmt = (n: number) => n.toLocaleString('en-US');

export default function WeeklyRecap({ game }: { game: GameState }) {
  const week = game.lastWeek;
  const justGone = addDays(weekStartOf(calendarToday()), -7);
  const [closed, setClosed] = useState(true);

  useEffect(() => {
    try { setClosed(localStorage.getItem(SEEN_KEY) === week?.key); } catch { setClosed(false); }
  }, [week?.key]);

  if (!week || week.key !== justGone || closed) return null;

  const close = () => {
    setClosed(true);
    try { localStorage.setItem(SEEN_KEY, week.key); } catch { /* shown again next visit */ }
  };
  const best = week.xp > 0 && week.xp >= game.bestWeekXp;
  const stat = (Icon: typeof Trophy, value: string, label: string) => (
    <div className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-amber-100">
      <Icon size={16} className="flex-shrink-0 text-amber-600" />
      <div>
        <p className="text-base font-bold leading-tight text-gray-900 tabular-nums">{value}</p>
        <p className="text-[11px] text-gray-500" data-es>{label}</p>
      </div>
    </div>
  );

  return (
    <section className="tt-xp-rise mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4" aria-label="Last week">
      <div className="mb-3 flex items-start gap-2">
        <div className="flex-1">
          <h3 className="text-base font-semibold text-gray-900"><Bi>Your week in review</Bi></h3>
          <p className="text-sm text-gray-600">
            {best ? <Bi>Your best week yet. Keep it going.</Bi> : week.xp > 0 ? <Bi>Here is how last week went. A fresh set of weekly missions is waiting.</Bi> : <Bi>A quiet week. A fresh set of weekly missions is waiting.</Bi>}
          </p>
        </div>
        <button type="button" onClick={close} aria-label="Close" className="rounded p-1 text-gray-400 hover:text-gray-700"><X size={16} /></button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stat(Sparkles, `${week.xp >= 0 ? '+' : ''}${fmt(week.xp)}`, 'XP earned')}
        {stat(CircleCheck, fmt(week.tasks), week.tasks === 1 ? 'task finished' : 'tasks finished')}
        {stat(Trophy, fmt(week.missions), week.missions === 1 ? 'mission done' : 'missions done')}
        {stat(CalendarCheck, `${week.days} of 5`, 'working days active')}
      </div>
    </section>
  );
}
