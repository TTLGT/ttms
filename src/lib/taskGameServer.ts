import type { DocumentSnapshot, QuerySnapshot, Transaction } from 'firebase-admin/firestore';
import { adminDb } from './firebase-admin';
import { taskOwnerDoc } from './personalTasksServer';
import { officeToday } from '@/types/celebration';
import { normalizeEmail } from './accessControl';
import { TIME_OFF_COLLECTION } from '@/types/attendance';
import {
  GameTurn, addDays, cleanGameState, nextWorkingDay, prevWorkingDay, type CosmeticId, type GameEvent, type GameRules, type GameState,
} from '@/types/taskGame';
import type { PersonalTask } from '@/types/task';
import { TAPPED_METRICS, targetsMet, type SalesDay } from '@/types/salesDay';
import { cleanTaskStreak, liveTaskStreak, streakNeedsOffDays, type TaskStreak } from '@/types/taskStreak';

/**
 * Server side of game mode — see src/types/taskGame.ts for the rules.
 *
 * The state sits on the person's own `personalTasks/{uid}` document, beside
 * their reminder settings and board columns, and is written in the same
 * transaction as the task change that moved it. Two tabs ticking two tasks
 * at once therefore both count, rather than the second save overwriting the
 * first one's XP.
 */

export function gameFrom(owner: DocumentSnapshot): GameState {
  return cleanGameState(owner.data()?.game);
}

/**
 * The person's days off for the streak: every day covered by one of their
 * time-off requests that is waiting or approved, any kind. Waiting counts on
 * purpose — the streak should freeze from the moment somebody asks, not from
 * whenever HR gets round to it, and a request refused after the days have
 * gone by has already done no harm worth taking back. Refused and withdrawn
 * requests freeze nothing.
 *
 * One equality query on `email`, which Firestore indexes by itself, and only
 * when game mode is on — it costs one read per request the person has ever
 * made, which is a handful. Days more than 120 back are dropped: the streak
 * never looks further than prevWorkingDay() does.
 */
export async function offDaysFor(email: string | undefined, today: string, tx?: Transaction): Promise<Set<string>> {
  const who = normalizeEmail(email);
  if (!who) return new Set();
  const query = adminDb.collection(TIME_OFF_COLLECTION).where('email', '==', who);
  return offDaysIn(tx ? await tx.get(query) : await query.get(), today);
}

function offDaysIn(snap: QuerySnapshot, today: string): Set<string> {
  const out = new Set<string>();
  const floor = addDays(today, -120);
  for (const d of snap.docs) {
    const r = d.data();
    if (r.status !== 'pending' && r.status !== 'approved') continue;
    if (typeof r.from !== 'string' || typeof r.to !== 'string' || r.to < floor) continue;
    let day = r.from < floor ? floor : r.from;
    for (let i = 0; i < 200 && day <= r.to; i++, day = addDays(day, 1)) out.add(day);
  }
  return out;
}

/** The time stamps a turn needs: the office's day, and now. */
export function gameClock() {
  return { today: officeToday(), now: new Date().toISOString() };
}

/**
 * The first look of the day: penalties and new missions. Runs only when the
 * stored check is for an earlier day, so on every other read it costs nothing
 * — not even the transaction.
 */
export async function runDailyCheck(
  uid: string,
  email: string | undefined,
  /** `sellsLoads()` of the caller: whether today's missions include role ones. */
  seller: boolean,
  stored: GameState,
  openTasks: PersonalTask[],
): Promise<{ game: GameState; events: GameEvent[] }> {
  const { today, now } = gameClock();
  if (!stored.enabled || stored.lastCheckDate === today) return { game: stored, events: [] };

  const owner = taskOwnerDoc(uid);
  const offDays = await offDaysFor(email, today);
  return adminDb.runTransaction(async (tx) => {
    // Read again inside: a second tab opened the same morning must not
    // charge the overdue penalty twice.
    const fresh = gameFrom(await tx.get(owner));
    if (!fresh.enabled || fresh.lastCheckDate === today) return { game: fresh, events: [] };
    const turn = new GameTurn(fresh, today, now, offDays, seller);
    turn.onNewDay(openTasks);
    const out = turn.finish();
    tx.set(owner, { game: out.state }, { merge: true });
    return { game: out.state, events: out.events };
  });
}

/**
 * A seller's day moved (a tap, a logged call, the day closing): pay the
 * taps and the all-targets bonus. Its own transaction on the owner document,
 * so two taps at once both count. Nothing happens, and nothing is written,
 * with game mode off. `null` when there was nothing to say.
 */
export async function rewardSalesDay(
  uid: string,
  day: Pick<SalesDay, 'targets' | 'done'>,
): Promise<{ game: GameState; events: GameEvent[] } | null> {
  const { today, now } = gameClock();
  const owner = taskOwnerDoc(uid);
  const { met, set } = targetsMet(day);
  const taps = TAPPED_METRICS.reduce((n, m) => n + day.done[m], 0);
  return adminDb.runTransaction(async (tx) => {
    const state = gameFrom(await tx.get(owner));
    if (!state.enabled) return null;
    // Only people who sell have a sales day, so this caller always sells.
    const turn = new GameTurn(state, today, now, undefined, true);
    turn.onSalesDay(taps, met, set);
    const out = turn.finish();
    tx.set(owner, { game: out.state }, { merge: true });
    return { game: out.state, events: out.events };
  });
}

/** One change to the game inside a transaction the caller already holds. */
export function writeGame(tx: Transaction, uid: string, game: GameState) {
  tx.set(taskOwnerDoc(uid), { game }, { merge: true });
}

export class GameOptionRefused extends Error {}

/**
 * Switch game mode on or off, change the theme, or choose Gentle or Hard.
 *
 * Turning it on starts the count from today, always under Gentle: the day's
 * check is marked done without charging anything, and a streak left over from
 * the last time it was on is cleared quietly rather than charged as broken —
 * the person did not break it, they put the game down.
 *
 * Anything into or out of Hard waits for the next working day
 * (`pendingChange`, applied by the first look of that day in
 * GameTurn.onNewDay()), so a day is never charged half by one set of rules
 * and half by the other. Gentle ↔ off is immediate. Asking for the rules
 * already in force — or turning the game back on while an "off" is waiting —
 * cancels whatever was waiting. See src/types/taskGame.ts.
 */
export async function setGameOptions(
  uid: string,
  email: string | undefined,
  /** `sellsLoads()` of the caller — switching on and swapping both deal missions. */
  seller: boolean,
  options: { enabled?: boolean; theme?: GameState['theme']; rules?: GameRules; swap?: string; cosmetic?: { id: CosmeticId; on: boolean } },
): Promise<GameState> {
  const { today, now } = gameClock();
  const owner = taskOwnerDoc(uid);
  // The person's time off decides which day is "the next working day", and
  // whether an old streak is still alive when the game is switched on.
  const offDays = await offDaysFor(email, today);
  return adminDb.runTransaction(async (tx) => {
    const state = gameFrom(await tx.get(owner));
    if (options.theme) state.theme = options.theme;
    const next = nextWorkingDay(today, offDays);

    if (options.enabled === true && !state.enabled) {
      state.enabled = true;
      state.rules = 'gentle';
      state.pendingChange = null;
      if (state.lastActiveDate && state.lastActiveDate < prevWorkingDay(today, offDays)) state.streak = 0;
      state.lastCheckDate = null;
      const turn = new GameTurn(state, today, now, offDays, seller);
      turn.onNewDay([]);
      Object.assign(state, turn.finish().state);
    } else if (options.enabled === true && state.pendingChange?.to === 'off') {
      // Changed their mind before the day came.
      state.pendingChange = null;
    } else if (options.enabled === false && state.enabled) {
      if (state.rules === 'hard') state.pendingChange = { to: 'off', from: next };
      else { state.enabled = false; state.pendingChange = null; }
    }

    if (options.rules && state.enabled) {
      if (options.rules === state.rules) {
        state.pendingChange = null;
      } else {
        if (options.rules === 'hard' && state.hardAgainFrom && state.hardAgainFrom > today) {
          throw new GameOptionRefused(`Hard mode can be chosen again from ${state.hardAgainFrom}.`);
        }
        state.pendingChange = { to: options.rules, from: next };
      }
    }

    // Today's one mission swap (G2). It deals a mission and nothing else: no
    // XP moves, so it does not open a way to set XP from a request.
    if (options.swap) {
      const turn = new GameTurn(state, today, now, offDays, seller);
      if (!turn.swapMission(options.swap)) {
        throw new GameOptionRefused('That mission can’t be swapped. You get one swap a day, for a mission not done yet, and only when there is another of its kind.');
      }
      Object.assign(state, turn.finish().state);
    }

    // Showing or hiding one collection item (G3). Drawing only: nothing is
    // earned or lost, and an item not earned yet can be hidden in advance.
    if (options.cosmetic) {
      const { id, on } = options.cosmetic;
      state.cosmeticsOff = on ? state.cosmeticsOff.filter((c) => c !== id) : [...new Set([...state.cosmeticsOff, id])];
    }

    tx.set(owner, { game: state }, { merge: true });
    return state;
  });
}

/**
 * The plain streak as it stands today, for the page — see
 * src/types/taskStreak.ts. Reads the person's time off only when the streak
 * would otherwise look broken, so an ordinary visit spends nothing on it.
 * Nothing is written: a broken streak is worked out on read, and the stored
 * one is corrected by the next save that moves it.
 */
export async function liveStreakFor(owner: DocumentSnapshot, email: string | undefined): Promise<TaskStreak> {
  const today = officeToday();
  const stored = cleanTaskStreak(owner.data()?.streak);
  const offDays = streakNeedsOffDays(stored, today) ? await offDaysFor(email, today) : undefined;
  return liveTaskStreak(stored, today, offDays);
}
