'use client';

import { useEffect, useState } from 'react';
import { Check, Volume2, VolumeX, X } from 'lucide-react';
import { Bi } from '@/components/spanish/Es';
import { skinFor } from '@/components/tasks/taskSkins';
import { artUrl } from '@/components/tasks/taskSkinArt';
import { SCENE_THEMES } from '@/components/tasks/gameSceneArt';
import { useGameSounds } from '@/lib/gameSounds';
import {
  GAME_RULES, GAME_RULES_LABEL, GAME_RULES_TEXT, GAME_THEMES, levelTitle,
  type GameRules, type GameState, type GameTheme,
} from '@/types/taskGame';

/**
 * The three choices worth making when game mode is switched on (G5 of the
 * game mode redesign): the theme, Gentle or Hard, and sound on this
 * computer. Opened over the Missions tab by the Game mode button.
 *
 * Every choice goes through the ordinary options save, so it changes nothing
 * the rules do not already allow: game mode always starts under Gentle, and
 * picking Hard here waits for the next working day like it does anywhere
 * else. Closing it without choosing keeps what is there.
 */
export default function GameSetup({ game, onSave, onClose }: {
  game: GameState;
  onSave: (o: { theme?: GameTheme; rules?: GameRules }) => Promise<unknown> | void;
  onClose: () => void;
}) {
  const [theme, setTheme] = useState<GameTheme>(game.theme);
  const [rules, setRules] = useState<GameRules>(game.pendingChange?.to === 'hard' ? 'hard' : game.rules);
  const [sounds, setSounds] = useGameSounds();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const start = async () => {
    setSaving(true);
    try {
      if (theme !== game.theme) await onSave({ theme });
      const nowRules = game.pendingChange?.to === 'hard' ? 'hard' : game.rules;
      if (rules !== nowRules) await onSave({ rules });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const skin = skinFor(theme);
  const themes = Object.keys(GAME_THEMES) as GameTheme[];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Set up game mode" onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start gap-3 border-b border-gray-100 px-6 py-4">
          <div className="flex-1">
            <h2 className="text-lg font-semibold text-gray-900"><Bi>Set up game mode</Bi></h2>
            <p className="text-sm text-gray-500"><Bi>Three choices. You can change any of them later on the Missions tab.</Bi></p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-gray-400 hover:text-gray-700"><X size={18} /></button>
        </div>

        <div className="space-y-6 px-6 py-5">
          <section>
            <h3 className="mb-2 text-sm font-semibold text-gray-900"><Bi>1. Pick a theme</Bi></h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {themes.map((t) => {
                const s = skinFor(t);
                const on = t === theme;
                return (
                  <button key={t} type="button" onClick={() => setTheme(t)} aria-pressed={on}
                    className={`relative h-24 overflow-hidden rounded-xl text-left text-white ring-2 transition ${on ? 'ring-amber-400' : 'ring-transparent hover:ring-gray-300'}`}
                    style={{ backgroundColor: s.ground, backgroundImage: artUrl(t), backgroundSize: 'auto 100%', backgroundPosition: 'right center', backgroundRepeat: 'no-repeat' }}>
                    <span className="absolute inset-0 bg-gradient-to-r from-[rgba(0,0,0,0.65)] to-transparent" />
                    <span className="relative block px-3 pt-2.5">
                      <span className={`block font-semibold ${s.font}`}>{GAME_THEMES[t].label}</span>
                      <span className="block text-[11px] text-[rgba(255,255,255,0.75)]">{levelTitle(1, t)} → {levelTitle(30, t)}</span>
                    </span>
                    {on && <Check size={16} className="absolute right-2 top-2 rounded-full bg-amber-400 p-0.5 text-gray-900" />}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-gray-500">
              {`Your Today scene: ${SCENE_THEMES[theme].stops[0]} to ${SCENE_THEMES[theme].stops[3]}. The theme changes the words and pictures, never your XP.`}
            </p>
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold text-gray-900"><Bi>2. Gentle or Hard</Bi></h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {GAME_RULES.map((r) => {
                const on = r === rules;
                return (
                  <button key={r} type="button" onClick={() => setRules(r)} aria-pressed={on}
                    className={`rounded-xl border-2 px-3 py-2.5 text-left ${on ? 'border-amber-400 bg-amber-50' : 'border-gray-200 hover:border-gray-300'}`}>
                    <span className="flex items-center gap-2 font-semibold text-gray-900">
                      {GAME_RULES_LABEL[r]}{r === 'gentle' && <span className="text-xs font-normal text-gray-500">· <span data-es>recommended</span></span>}
                    </span>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-gray-600">
                      {GAME_RULES_TEXT[r].slice(0, r === 'hard' ? 4 : 3).map((line) => <li key={line}>{line}</li>)}
                    </ul>
                  </button>
                );
              })}
            </div>
            {rules === 'hard' && (
              <p className="mt-2 text-xs text-amber-800"><Bi>Hard starts on your next working day. Until then you play by Gentle rules, and you can change your mind.</Bi></p>
            )}
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold text-gray-900"><Bi>3. Sound on this computer</Bi></h3>
            <button type="button" onClick={() => setSounds(!sounds)} aria-pressed={sounds}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${sounds ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
              {sounds ? <Volume2 size={16} /> : <VolumeX size={16} />}
              <span data-es>{sounds ? 'Sounds on' : 'Sounds off'}</span>
            </button>
            <p className="mt-1 text-xs text-gray-500"><Bi>Short, quiet chimes for XP, missions and levels. Saved on this computer only, so it can be on at home and off in the office.</Bi></p>
          </section>
        </div>

        <div className="flex justify-end border-t border-gray-100 px-6 py-4">
          <button type="button" onClick={start} disabled={saving}
            className={`rounded-lg px-5 py-2 text-sm font-semibold disabled:opacity-50 ${skin.button}`}>
            <span data-es>{saving ? 'Saving…' : 'Start playing'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
