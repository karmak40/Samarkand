import { RNG } from '../core/rng';
import type { RunStats } from '../stats/tracker';
import { dailyKey, dailySeed } from './daily';

/**
 * Daily quests: three small goals a day, paid in souls.
 *
 * Trials are once in a profile's life; quests are why today's session is worth
 * opening. They count across every run of the day — campaign, daily and Horde
 * alike — so a short session still moves them, and they never ask for anything
 * a run wouldn't do anyway (kill, raze, clear, dash, rage): a quest that forces
 * an unfun way to play is a chore, not a reason to come back.
 *
 * The three are picked from the UTC date, so everyone has the same three on the
 * same day and they roll over with the daily seed. Rewards are a top-up, not an
 * income: all three together are about a third of an average run's harvest.
 */
export type QuestMeasure =
  | 'kills'
  | 'buildings'
  | 'rooms'
  | 'dashes'
  | 'rages'
  | 'souls'
  | 'perfectRooms'
  | 'streak'
  | 'dailyRuns';

export interface QuestDef {
  readonly id: string;
  readonly measure: QuestMeasure;
  readonly target: number;
  readonly reward: number;
}

export const QUESTS: readonly QuestDef[] = [
  { id: 'kills-150', measure: 'kills', target: 150, reward: 60 },
  { id: 'kills-400', measure: 'kills', target: 400, reward: 130 },
  { id: 'buildings-25', measure: 'buildings', target: 25, reward: 70 },
  { id: 'rooms-8', measure: 'rooms', target: 8, reward: 70 },
  { id: 'rooms-20', measure: 'rooms', target: 20, reward: 140 },
  { id: 'dashes-60', measure: 'dashes', target: 60, reward: 50 },
  { id: 'rages-4', measure: 'rages', target: 4, reward: 70 },
  { id: 'souls-500', measure: 'souls', target: 500, reward: 80 },
  { id: 'perfect-2', measure: 'perfectRooms', target: 2, reward: 90 },
  { id: 'streak-25', measure: 'streak', target: 25, reward: 80 },
  { id: 'daily-1', measure: 'dailyRuns', target: 1, reward: 60 },
];

const BY_ID = new Map(QUESTS.map((q) => [q.id, q]));

export function getQuest(id: string): QuestDef | undefined {
  return BY_ID.get(id);
}

/** Today's quests and how far along each is. Lives in the save. */
export interface QuestState {
  day: string;
  ids: string[];
  progress: number[];
  claimed: boolean[];
}

/** How many quests a day hands out. */
export const QUESTS_PER_DAY = 3;

/**
 * The day's three, all measuring different things — two kill quests on one day
 * would be one quest counted twice.
 */
export function questsForDay(day: string): QuestDef[] {
  const rng = new RNG(dailySeed(`quests:${day}`));
  const pool = [...QUESTS];
  const picked: QuestDef[] = [];
  while (picked.length < QUESTS_PER_DAY && pool.length > 0) {
    const i = Math.floor(rng.next() * pool.length);
    const q = pool.splice(i, 1)[0]!;
    if (picked.some((p) => p.measure === q.measure)) continue;
    picked.push(q);
  }
  return picked;
}

export function freshQuestState(day: string = dailyKey()): QuestState {
  const ids = questsForDay(day).map((q) => q.id);
  return { day, ids, progress: ids.map(() => 0), claimed: ids.map(() => false) };
}

/** Read a saved state back, or start the day over if it is from another day or broken. */
export function sanitizeQuestState(raw: unknown, day: string = dailyKey()): QuestState {
  if (!raw || typeof raw !== 'object') return freshQuestState(day);
  const data = raw as Partial<QuestState>;
  if (data.day !== day || !Array.isArray(data.ids) || !Array.isArray(data.progress) || !Array.isArray(data.claimed)) {
    return freshQuestState(day);
  }
  const fresh = freshQuestState(day);
  // The day's three are derived, not trusted: only the progress comes from the save.
  if (fresh.ids.join() !== data.ids.join()) return fresh;
  return {
    day,
    ids: fresh.ids,
    progress: fresh.ids.map((_, i) => {
      const v = data.progress![i];
      return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
    }),
    claimed: fresh.ids.map((_, i) => data.claimed![i] === true),
  };
}

/** What one finished run contributes to a measure. */
export function runContribution(measure: QuestMeasure, run: RunStats, daily: boolean): number {
  switch (measure) {
    case 'kills':
      return run.totalKills;
    case 'buildings':
      return run.buildingsDestroyed;
    case 'rooms':
      return run.roomsCleared;
    case 'dashes':
      return run.dashesUsed;
    case 'rages':
      return run.ragesUsed;
    case 'souls':
      return Math.floor(run.soulsCollected);
    case 'perfectRooms':
      return run.perfectRooms;
    case 'streak':
      return run.bestKillStreak;
    case 'dailyRuns':
      return daily ? 1 : 0;
  }
}

/**
 * Fold a finished run into the day's quests. Returns the quests it completed, whose
 * rewards the caller pays. A streak is the best of the day, not a sum: two runs of
 * twelve are not a streak of twenty-four.
 */
export function advanceQuests(state: QuestState, run: RunStats, daily: boolean): QuestDef[] {
  const done: QuestDef[] = [];
  state.ids.forEach((id, i) => {
    const q = getQuest(id);
    if (!q || state.claimed[i]) return;
    const add = runContribution(q.measure, run, daily);
    state.progress[i] = q.measure === 'streak' ? Math.max(state.progress[i]!, add) : state.progress[i]! + add;
    if (state.progress[i] >= q.target) {
      state.progress[i] = q.target;
      state.claimed[i] = true;
      done.push(q);
    }
  });
  return done;
}
