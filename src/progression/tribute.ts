/**
 * The cult's tribute: souls that gather while the player is away.
 *
 * Every settlement the monster has razed is a place that now fears it, and fear pays.
 * The first thing a returning player sees is a number that grew without them — the
 * most reliable "come back tomorrow" a game has — and a rewarded ad to double it,
 * which is an ad the player asks for rather than one pushed at them.
 *
 * Generous on purpose and capped on purpose: a few runs' worth at most, so it eases
 * the climb toward the next unlock without replacing playing.
 */
export const TRIBUTE = {
  /** Shorter absences pay nothing — a tab switch is not "coming back". */
  minAwayMinutes: 20,
  /** Hours of absence that count; after this the cult stops collecting. */
  capHours: 8,
  /** Souls an hour for a brand-new cult… */
  baseRate: 4,
  /** …plus this per hunt ever run: the more villages have burned, the more they fear… */
  perRun: 0.5,
  /** …up to this. */
  maxRate: 20,
} as const;

/** Souls an hour, given how many runs the profile has played. */
export function tributeRate(runs: number): number {
  return Math.min(TRIBUTE.maxRate, TRIBUTE.baseRate + Math.max(0, runs) * TRIBUTE.perRun);
}

/** What the cult gathered over `awayMs`. Whole souls; zero for a short absence or a clock that ran backwards. */
export function tributeFor(awayMs: number, runs: number): number {
  if (!(awayMs >= TRIBUTE.minAwayMinutes * 60_000)) return 0;
  const hours = Math.min(TRIBUTE.capHours, awayMs / 3_600_000);
  return Math.floor(hours * tributeRate(runs));
}
