/**
 * The daily seed.
 *
 * Every generator in a run is forked from one number, so a shared seed means a
 * shared run: the same map, the same settlements, the same cards on offer. That is
 * the whole feature — one number derived from the UTC date, identical for everyone
 * on the planet for the same 24 hours.
 *
 * What a profile has unlocked plays no part in it: a daily draws from everything there
 * is. Only the body is the player's own.
 *
 * UTC on purpose: a local-midnight rollover would give players in different
 * timezones different "todays", and comparing results would stop meaning anything.
 */

import { seedFrom } from '../core/rng';

const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` in UTC — the identity of a daily run. */
export function dailyKey(nowMs: number = Date.now()): string {
  const date = new Date(nowMs);
  const month = `${date.getUTCMonth() + 1}`.padStart(2, '0');
  const day = `${date.getUTCDate()}`.padStart(2, '0');
  return `${date.getUTCFullYear()}-${month}-${day}`;
}

/**
 * Hash a date key into a run seed.
 *
 * Any hash would do; what matters is that consecutive days look unrelated, so the
 * daily doesn't drift through a family of similar maps over a week.
 */
export function dailySeed(key: string = dailyKey()): number {
  return seedFrom(key);
}

/** Short shareable form of a seed: base36, uppercase, fixed width. */
export function seedLabel(seed: number): string {
  return seed.toString(36).toUpperCase().padStart(7, '0');
}

/** Seconds until the next daily seed rolls over. */
export function secondsUntilNextDaily(nowMs: number = Date.now()): number {
  return Math.max(0, Math.round((DAY_MS - (nowMs % DAY_MS)) / 1000));
}

/** "14h 09m" — the countdown shown on the menu. */
export function formatCountdown(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${`${minutes}`.padStart(2, '0')}m`;
  return `${minutes}m`;
}

/**
 * The other way: a seed someone typed or a link carried, back to a number. Forgiving
 * about case, spaces and the "seed" word around it; null for anything that is not a
 * seed this game could have shown.
 */
export function parseSeedLabel(text: string): number | null {
  const cleaned = text.trim().toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (cleaned.length === 0 || cleaned.length > 7) return null;
  const value = Number.parseInt(cleaned, 36);
  if (!Number.isFinite(value) || value < 0 || value > 0xffffffff) return null;
  return value >>> 0;
}
