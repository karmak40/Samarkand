/**
 * When a full-screen ad between runs is allowed to play.
 *
 * The game is free and paid for by ads, but an ad that interrupts the thing the
 * player came for costs more players than it earns. So it is rare, predictable, and
 * only ever at a natural stop — the results screen, on the way to the next thing.
 *
 * - never in a new player's first runs: the first impression is the game;
 * - at most once every few runs, and never twice within a few minutes;
 * - never right after the player chose to watch a rewarded ad: they just gave an ad
 *   their attention voluntarily, and punishing that with another is how players learn
 *   to stop accepting rewarded ones.
 */
export const INTERSTITIAL = {
  minLifetimeRuns: 5,
  everyRuns: 3,
  minSecondsBetween: 180,
} as const;

export interface InterstitialContext {
  lifetimeRuns: number;
  /** Runs finished since the last interstitial this session (or since launch). */
  runsSinceLast: number;
  /** Seconds since the last interstitial this session; Infinity if none yet. */
  secondsSinceLast: number;
  /** A rewarded ad was watched on this results screen. */
  watchedRewarded: boolean;
}

export function interstitialDue(c: InterstitialContext): boolean {
  if (c.watchedRewarded) return false;
  if (c.lifetimeRuns < INTERSTITIAL.minLifetimeRuns) return false;
  if (c.runsSinceLast < INTERSTITIAL.everyRuns) return false;
  return c.secondsSinceLast >= INTERSTITIAL.minSecondsBetween;
}
