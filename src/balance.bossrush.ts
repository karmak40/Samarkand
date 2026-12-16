import type { HumanId } from './entities/human';

// ---------------------------------------------------------------------------
// Boss rush: every boss in the game, back to back, in campaign order. No map,
// no settlements between — only the arena, a draft and a breath before the next.
// ---------------------------------------------------------------------------

export interface BossRushStage {
  boss: HumanId;
  /** Whose arena and terrain the fight happens on. */
  biome: 1 | 2 | 3;
  /**
   * Depth the boss room is built at, which sets the boss's strength. Lower than
   * where the campaign meets the same boss: a rush build is a handful of drafts,
   * not a whole biome of settlements, relics and markets.
   */
  depth: number;
}

export const BOSS_RUSH_STAGES: readonly BossRushStage[] = [
  { boss: 'inquisitor', biome: 1, depth: 0 },
  { boss: 'warlord', biome: 1, depth: 2 },
  { boss: 'pyromancer', biome: 1, depth: 4 },
  { boss: 'khagan', biome: 2, depth: 7 },
  { boss: 'anchorite', biome: 3, depth: 10 },
  { boss: 'martyr', biome: 3, depth: 12 },
  { boss: 'bellringer', biome: 3, depth: 14 },
];

export const BOSS_RUSH_CONFIG = {
  /** Levels banked before the first boss, drafted at once. */
  startLevels: 11,
  /**
   * Max health the body starts with on top of its own. A campaign player meets the
   * first boss with a biome's worth of hide, markets and relics behind them; a rush
   * build has none of that, and the bare 120 died to one bolt ring.
   */
  monsterMaxHpBonus: 150,
  /** Damage every enemy in a rush deals, summons included — same dial as the ladder's. */
  enemyDamage: 0.6,
  /** Boss health in a rush: one fight with a few drafts, not the end of a biome. */
  bossHp: 0.5,
  /** Levels granted after each boss falls, on top of what the fight itself paid. */
  levelsPerBoss: 2,
  /** Share of max health restored between bosses. */
  healBetween: 0.75,
  /** After which stages (0-based) a mutation is offered. */
  mutationAfter: [1, 3, 5] as readonly number[],
  /** Souls the whole rush pays on top of what was picked up, per boss felled. */
  soulsPerBoss: 30,
};
