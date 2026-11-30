'use client';

import { Gamepad2 } from 'lucide-react';
import { usePersonalTasks } from '@/lib/personalTasks';

/**
 * The Game mode switch, in the Planner's tab bar beside Today, Tasks and
 * Calendar. It used to sit in the Tasks tab's filter row, where somebody who
 * starts their day on Today never came across it.
 *
 * It reads the page's one copy of the list (PersonalTasksProvider), so turning
 * it on here lights up whichever tab is open at once. The rules for turning
 * it off under Hard (next working day) are the server's, in GameTurn; this
 * only says so.
 */
export default function GameModeSwitch({ onTurnedOn }: { onTurnedOn?: () => void }) {
  const { tasks, game, saveGameOptions } = usePersonalTasks();
  const playing = !!game?.enabled;
  const turningOff = playing && game?.pendingChange?.to === 'off';
  const label = !playing ? 'Game mode' : turningOff ? 'Game mode (turning off)' : 'Game mode on';

  return (
    <button
      type="button"
      data-tour="planner-game"
      aria-pressed={playing}
      // Until the list is in, there is no game state to flip.
      disabled={tasks === null}
      onClick={async () => {
        await saveGameOptions({ enabled: !playing });
        if (!playing) onTurnedOn?.();
      }}
      title={!playing ? 'Earn XP and levels for finishing tasks. Only you see it.' : game?.rules === 'hard' ? 'Under Hard rules, turning it off takes effect the next working day' : 'Turn game mode off'}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium disabled:opacity-50 ${
        playing ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
      }`}
    >
      <Gamepad2 size={14} /> <span data-es>{label}</span>
    </button>
  );
}
