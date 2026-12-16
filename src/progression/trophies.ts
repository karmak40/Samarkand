import { HORDE_TROPHIES, RARITY } from '../balance';
import type { RNG } from '../core/rng';
import type { SkillCard } from './skills';

/** The trophy that never runs out, so a choice is never short. */
export const FALLBACK_TROPHY_ID = 'horde-second-breath';

/**
 * Draw `count` distinct Horde trophies (see `HORDE_TROPHIES`). One at max stacks is
 * never offered; rarer ones come up less, by the same rarity weights cards use.
 * The bottomless fallback only fills a choice the others can't.
 */
export function drawTrophies(rng: RNG, takenCount: (id: string) => number, count: number): SkillCard[] {
  const fallback = HORDE_TROPHIES.find((c) => c.id === FALLBACK_TROPHY_ID);
  const pool = HORDE_TROPHIES.filter((c) => c.enabled && c.id !== FALLBACK_TROPHY_ID && takenCount(c.id) < c.maxStacks);
  const picks: SkillCard[] = [];
  while (picks.length < count && pool.length > 0) {
    const chosen = rng.pickWeighted(pool, (c) => RARITY[c.rarity].weight);
    picks.push(chosen);
    pool.splice(pool.indexOf(chosen), 1);
  }
  if (picks.length < count && fallback) picks.push(fallback);
  return picks;
}
