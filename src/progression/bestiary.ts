import { BIOME_1_BOSS_WEIGHTS, CATHEDRAL_BOSS_WEIGHTS, HUMAN_ARCHETYPES, WARCAMP_BOSS_ID } from '../balance';
import type { HumanArchetype, HumanId } from '../entities/human';

/**
 * The bestiary's catalogue: who the player can meet, in reading order, and where.
 *
 * Pure data over the archetype table, so a new defender or boss shows up in the
 * bestiary — and in its "meet everyone" trial — the moment it is added there.
 */

/** The biome a defender first takes the field in. Bosses by the act they close. */
export function enemyBiome(id: HumanId): 1 | 2 | 3 {
  if (id in BIOME_1_BOSS_WEIGHTS) return 1;
  if (id === WARCAMP_BOSS_ID) return 2;
  if (id in CATHEDRAL_BOSS_WEIGHTS) return 3;
  return HUMAN_ARCHETYPES[id].minBiome ?? 1;
}

const isBoss = (a: HumanArchetype): boolean => a.role === 'boss';

/**
 * Every enabled defender, defenders first and bosses after, each group by the
 * biome it belongs to and then by table order — the order a run meets them in.
 */
export const BESTIARY_IDS: readonly HumanId[] = Object.values(HUMAN_ARCHETYPES)
  .filter((a) => a.enabled)
  .map((a, index) => ({ a, index }))
  .sort(
    (x, y) =>
      Number(isBoss(x.a)) - Number(isBoss(y.a)) ||
      enemyBiome(x.a.id) - enemyBiome(y.a.id) ||
      x.index - y.index,
  )
  .map(({ a }) => a.id);

/** The lifetime fields the bestiary reads. Structural, like `LifetimeSnapshot`. */
export interface BestiaryRecord {
  enemiesMet: Record<string, number>;
  killsByEnemy: Record<string, number>;
}

/**
 * Whether the player has met this defender. A kill counts as a meeting too, so a
 * save from before encounters were recorded still opens every page it earned.
 */
export function isEnemyKnown(record: BestiaryRecord, id: string): boolean {
  return (record.enemiesMet[id] ?? 0) > 0 || (record.killsByEnemy[id] ?? 0) > 0;
}
