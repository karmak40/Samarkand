import { parseSeedLabel, seedLabel } from './daily';

/**
 * A friend's run to beat: the seed from their postcard, and — when it came by link —
 * how many they killed on it. Played as a plain campaign start (first land, plain
 * rung, no checkpoint), so the lands and the map are the ones they had.
 */
export interface Challenge {
  seed: number;
  /** The friend's kills, when the link carried them; null for a typed seed. */
  kills: number | null;
}

/** `?seed=1FX6JGG&k=147` → a challenge; null when the page was opened plainly. */
export function challengeFromQuery(search: string): Challenge | null {
  const q = new URLSearchParams(search);
  const raw = q.get('seed');
  if (!raw) return null;
  const seed = parseSeedLabel(raw);
  if (seed === null) return null;
  const k = Number.parseInt(q.get('k') ?? '', 10);
  return { seed, kills: Number.isFinite(k) && k >= 0 && k < 1_000_000 ? k : null };
}

/** The link a postcard carries, when the build knows where the web version lives. */
export function challengeLink(base: string, seed: number, kills: number): string {
  const url = new URL(base);
  url.searchParams.set('seed', seedLabel(seed));
  url.searchParams.set('k', String(Math.max(0, Math.floor(kills))));
  return url.toString();
}

export type ChallengeVerdict = 'won' | 'tied' | 'lost';

export function challengeVerdict(theirs: number, yours: number): ChallengeVerdict {
  return yours > theirs ? 'won' : yours === theirs ? 'tied' : 'lost';
}
