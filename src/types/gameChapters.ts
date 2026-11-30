import type { GameTheme } from './taskGame';

/**
 * Game mode's monthly chapters (G4 of the game mode redesign, agreed
 * 2026-11-29: "chapters are monthly"). Each calendar month, in office time,
 * is a chapter: a route of CHAPTER_STOPS stops named by the theme, walked by
 * the XP earned that month. Reaching the last stop pays CHAPTER_BONUS_XP once
 * and the month is kept in `chaptersDone`.
 *
 * Pure content and arithmetic. The engine (GameTurn in taskGame.ts) moves
 * the chapter as a side effect of awarding XP, so — like everything else in
 * game mode — there is no route that sets it.
 *
 * Only XP gained moves the route; a penalty under Hard costs XP and can cost
 * a level, but never walks anybody back along the month's map. The map is a
 * record of the month's work, not a second scoreboard to lose.
 *
 * The goal is fixed rather than scaled to the month's working days: at about
 * 300 XP on a good day it is some 17 good days, so a steady month finishes
 * and a month with a week off still can. Change it and change the guide.
 */

export const CHAPTER_STOPS = 8;
export const CHAPTER_XP_GOAL = 5000;
export const CHAPTER_BONUS_XP = 300;

/** Twelve chapter titles per theme, January first. Game content: themed on purpose. */
const TITLES: Record<GameTheme, readonly string[]> = {
  freight: ['The Winter Haul', 'Cold Chain', 'Spring Thaw', 'Produce Season', 'Lane Builder', 'The Summer Rush',
    'Coast to Coast', 'Heat Wave Run', 'Back to the Shelves', 'Harvest Lanes', 'Peak Season', 'The Holiday Rush'],
  wizarding: ['The Frost Spell', 'The Hidden Library', 'Spring Potions', 'The Rune Trial', 'The Starlit Tower', 'Midsummer Charms',
    'The Dragon Road', 'The Summer Grimoire', 'The Return to School', 'The Harvest Moon', 'The Night of Spirits', 'The Winter Ball'],
  empire: ['The Winter Siege', 'The Northern March', 'The Spring Muster', 'The River Crossing', 'The Grand Tourney', 'The Summer Campaign',
    'The Desert Road', 'The Long Siege', 'The Harvest Tithe', 'The Autumn Council', 'The Iron Pass', 'The Crown of Winter'],
  fairy: ['The Frost Garden', 'The Snowdrop Path', 'The First Bloom', 'The April Showers', 'The May Dance', 'The Midsummer Court',
    'The Firefly Nights', 'The Golden Meadow', 'The Seed Gathering', 'The Falling Leaves', 'The Mushroom Moon', 'The Winter Court'],
  space: ['The Cold Launch', 'The Asteroid Belt', 'The Equinox Orbit', 'The Red Planet', 'The Ring Run', 'The Solstice Burn',
    'The Gas Giants', 'The Meteor Season', 'The Outer Moons', 'The Comet Chase', 'The Dark Side', 'The Deep Space Holiday'],
  pirate: ['The Winter Gale', 'The Fog Banks', 'The Trade Winds', 'The Coral Reefs', 'The Treasure Map', 'The Doldrums',
    'The Hurricane Run', 'The Silver Fleet', 'The Smugglers’ Cove', 'The Ghost Ship', 'The Kraken Waters', 'The Last Voyage of the Year'],
};

/** Sixteen places per theme; each month walks eight of them, starting four further on. */
const PLACES: Record<GameTheme, readonly string[]> = {
  freight: ['Dallas', 'Memphis', 'Atlanta', 'Laredo', 'Chicago', 'Kansas City', 'Denver', 'Phoenix',
    'Los Angeles', 'Seattle', 'Salt Lake City', 'Columbus', 'Nashville', 'Charlotte', 'Jacksonville', 'Houston'],
  wizarding: ['The Library', 'The Observatory', 'The Great Hall', 'The Potion Vault', 'The Owl Loft', 'The Crystal Cave', 'The Moon Bridge', 'The Rune Gate',
    'The Enchanted Forest', 'The Floating Isle', 'Dragon Peak', 'Mirror Lake', 'The Star Chamber', 'The Hidden Stair', 'The Old Ruins', 'The High Tower'],
  empire: ['The Village', 'The Fortress', 'The Harbour', 'The Abbey', 'The Mill', 'The Market Town', 'The Watchtower', 'The Bridge Fort',
    'The Royal Forest', 'The Silver Mine', 'The Border Wall', 'The Summer Palace', 'The Cathedral', 'The Capital', 'The Old Keep', 'The Throne Hall'],
  fairy: ['The Mushroom Ring', 'The Moon Pond', 'The Crystal Tree', 'Willow Hollow', 'Bluebell Wood', 'Dew Falls', 'Acorn Hill', 'The Rose Arbour',
    'Firefly Marsh', 'The Petal Bridge', 'The Fern Grotto', 'Star Meadow', 'The Honey Hive', 'Lily Lake', 'The Glade', 'The Oak Throne'],
  space: ['The Moon', 'Mars', 'Jupiter', 'Europa', 'Saturn', 'Titan', 'The Asteroid Belt', 'Neptune',
    'Pluto', 'Comet Station', 'The Nebula', 'The Space Dock', 'The Ring Gate', 'Venus', 'Mercury', 'The Far Beacon'],
  pirate: ['Skull Isle', 'Coral Bay', 'Gold Cove', 'Parrot Key', 'Shark Reef', 'Smugglers’ Den', 'Lighthouse Rock', 'Mermaid Lagoon',
    'Cannon Point', 'Rum Harbour', 'The Black Cliffs', 'Storm Cape', 'The Sunken Wreck', 'Turtle Beach', 'Treasure Island', 'The Home Port'],
};

/** 'YYYY-MM' of an office date. */
export const monthOf = (date: string) => date.slice(0, 7);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "November 2026" — a month spelled out, never a slashed date. */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[(m || 1) - 1]} ${y}`;
}

export function chapterTitle(theme: GameTheme, month: string): string {
  return TITLES[theme][(Number(month.slice(5, 7)) || 1) - 1];
}

/** The month's stops, first to last. The last is where the chapter ends. */
export function chapterStops(theme: GameTheme, month: string): string[] {
  const list = PLACES[theme];
  const start = ((Number(month.slice(5, 7)) || 1) - 1) * 4;
  return Array.from({ length: CHAPTER_STOPS }, (_, i) => list[(start + i) % list.length]);
}

/** How many stops a month's XP has reached, 0–CHAPTER_STOPS. */
export function stopsFor(xp: number): number {
  return Math.max(0, Math.min(CHAPTER_STOPS, Math.floor(xp / (CHAPTER_XP_GOAL / CHAPTER_STOPS))));
}

/** The month's chapter as stored on the game state. */
export interface GameChapter {
  month: string;
  /** XP gained this month while game mode was on. Gains only. */
  xp: number;
  /** Stops reached, as announced — so each is announced once. */
  stops: number;
  done: boolean;
}

export function freshChapter(month: string): GameChapter {
  return { month, xp: 0, stops: 0, done: false };
}

export function cleanChapter(raw: unknown): GameChapter | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.month !== 'string' || !/^\d{4}-\d{2}$/.test(r.month)) return null;
  const xp = typeof r.xp === 'number' && Number.isFinite(r.xp) ? Math.max(0, r.xp) : 0;
  const stops = typeof r.stops === 'number' ? Math.max(0, Math.min(CHAPTER_STOPS, Math.floor(r.stops))) : 0;
  return { month: r.month, xp, stops, done: r.done === true };
}

/** This month's chapter: the stored one when it is this month's, else a fresh one. */
export function chapterOf(state: { chapter: GameChapter | null }, today: string): GameChapter {
  const month = monthOf(today);
  return state.chapter?.month === month ? state.chapter : freshChapter(month);
}
