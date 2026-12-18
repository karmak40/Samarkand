/**
 * Nights in a row: the first run of each day pays a bonus that grows with every
 * consecutive day the monster came back, and resets after a missed one.
 *
 * Kept small on purpose. The bonus has to be worth a short run on a busy day, not
 * so large that missing a day feels like a fine — a streak that punishes is a reason
 * to quit for good the first time it breaks.
 */
export const STREAK = {
  base: 15,
  perDay: 10,
  max: 75,
} as const;

export interface StreakState {
  /** `dailyKey` of the last day a run was finished; '' before the first. */
  day: string;
  count: number;
  best: number;
}

export function newStreak(): StreakState {
  return { day: '', count: 0, best: 0 };
}

export function streakReward(count: number): number {
  return Math.min(STREAK.max, STREAK.base + STREAK.perDay * Math.max(0, count - 1));
}

/**
 * A run just finished on `today`. Returns the new state and what it paid — zero for
 * a second run on the same day.
 */
export function advanceStreak(
  state: StreakState,
  today: string,
  yesterday: string,
): { state: StreakState; reward: number } {
  if (state.day === today) return { state, reward: 0 };
  const count = state.day === yesterday ? state.count + 1 : 1;
  return { state: { day: today, count, best: Math.max(state.best, count) }, reward: streakReward(count) };
}

/** The streak as it stands today: still alive if the last run was today or yesterday. */
export function liveStreak(state: StreakState, today: string, yesterday: string): number {
  return state.day === today || state.day === yesterday ? state.count : 0;
}

export function sanitizeStreak(raw: unknown): StreakState {
  if (!raw || typeof raw !== 'object') return newStreak();
  const r = raw as Partial<StreakState>;
  const day = typeof r.day === 'string' ? r.day : '';
  const count = typeof r.count === 'number' && Number.isFinite(r.count) ? Math.max(0, Math.floor(r.count)) : 0;
  const best = typeof r.best === 'number' && Number.isFinite(r.best) ? Math.max(count, Math.floor(r.best)) : count;
  return { day, count, best };
}
