'use client';

import { useEffect, useState } from 'react';

/**
 * Game mode's sounds (G5 of the game mode redesign, 2026-11-29: "sounds
 * yes", off by default). **Per computer, not per account**: a sound that is
 * fine at home is not fine in an open office, and the person knows which
 * computer they are at. So the switch is localStorage, never the profile.
 *
 * Every sound is a few notes synthesised with the Web Audio API — no audio
 * files to download, nothing sent anywhere. Quiet on purpose, and short: a
 * chime, not a jingle. Any failure (no audio, a browser that refuses to play
 * before a click) is silent; a sound must never break a save.
 */

const KEY = 'ttms.game.sounds';
const CHANGED = 'ttms:game-sounds';

export type GameSound = 'xp' | 'loss' | 'mission' | 'level' | 'down' | 'chapter';

export function soundsOn(): boolean {
  try { return localStorage.getItem(KEY) === 'on'; } catch { return false; }
}

export function setSoundsOn(on: boolean) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private window: stays off */ }
  window.dispatchEvent(new Event(CHANGED));
  if (on) playGameSound('xp');
}

/** The switch, kept in step across every place that draws it. */
export function useGameSounds(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const read = () => setOn(soundsOn());
    read();
    window.addEventListener(CHANGED, read);
    window.addEventListener('storage', read);
    return () => { window.removeEventListener(CHANGED, read); window.removeEventListener('storage', read); };
  }, []);
  return [on, setSoundsOn];
}

/** Notes as [frequency Hz, start s, length s]. */
const TUNES: Record<GameSound, [number, number, number][]> = {
  xp: [[880, 0, 0.09], [1318.5, 0.07, 0.14]],
  loss: [[392, 0, 0.12], [311.1, 0.1, 0.2]],
  mission: [[659.3, 0, 0.1], [880, 0.09, 0.1], [1174.7, 0.18, 0.22]],
  chapter: [[523.3, 0, 0.12], [659.3, 0.1, 0.12], [784, 0.2, 0.12], [1046.5, 0.3, 0.35]],
  level: [[523.3, 0, 0.1], [659.3, 0.09, 0.1], [784, 0.18, 0.1], [1046.5, 0.27, 0.12], [1318.5, 0.38, 0.45]],
  down: [[440, 0, 0.16], [349.2, 0.15, 0.16], [293.7, 0.3, 0.35]],
};

let ctx: AudioContext | null = null;

export function playGameSound(kind: GameSound) {
  if (!soundsOn()) return;
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = ctx ?? new AC();
    if (ctx.state === 'suspended') void ctx.resume();
    const t0 = ctx.currentTime + 0.01;
    for (const [freq, at, len] of TUNES[kind]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'loss' || kind === 'down' ? 'triangle' : 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0 + at);
      gain.gain.exponentialRampToValueAtTime(0.08, t0 + at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + at);
      osc.stop(t0 + at + len + 0.02);
    }
  } catch {
    /* No sound is the right failure. */
  }
}
