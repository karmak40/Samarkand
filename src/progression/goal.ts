import { type UnlockDef, UNLOCKS } from './unlocks';

/** The next thing in the lair worth saving souls for, and how far off it is. */
export interface UnlockGoal {
  readonly unlock: UnlockDef;
  readonly price: number;
  /** Souls on hand, capped at the price — what the progress bar shows. */
  readonly have: number;
  readonly fraction: number;
  /** Already within reach: the player only has to go and buy it. */
  readonly affordable: boolean;
}

/**
 * The cheapest unlock the player does not own.
 *
 * Cheapest, not "best": a goal exists to be reached, and the one a few runs away keeps
 * the next run worth starting. Ties break on tier then id, so the answer never changes
 * between two frames of the same screen.
 */
export function nextGoal(owned: ReadonlySet<string>, souls: number): UnlockGoal | null {
  let best: UnlockDef | null = null;
  for (const unlock of UNLOCKS) {
    if (owned.has(unlock.id)) continue;
    if (
      best === null ||
      unlock.price < best.price ||
      (unlock.price === best.price && (unlock.tier < best.tier || (unlock.tier === best.tier && unlock.id < best.id)))
    ) {
      best = unlock;
    }
  }
  if (best === null) return null;

  const have = Math.max(0, Math.min(Math.floor(souls), best.price));
  return {
    unlock: best,
    price: best.price,
    have,
    fraction: best.price > 0 ? have / best.price : 1,
    affordable: souls >= best.price,
  };
}
