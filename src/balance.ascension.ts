/**
 * The ascension ladder — difficulty past the first victory.
 *
 * Each rung adds one rule on top of every rung below it, so rung N is the whole
 * stack 1..N. A rung opens by winning a campaign run on the one beneath it; the
 * ladder itself opens with the first victory at all. Kept in its own file for the
 * same reason as `balance.horde.ts`: it is one feature's dial, not the core
 * campaign's.
 *
 * Every number here is a factor on something the campaign already tunes
 * (`ENEMY_TIER_SCALING`, `ENEMY_BUDGET_BASE`, `REINFORCEMENT_WAVE`, the market's
 * prices in `Game.openMarket`), so the ladder stays in step when those change.
 */

/** What a rung changes. Every field is optional; an absent one leaves the run alone. */
export interface AscensionRule {
  /** Multiplies every human's health. */
  enemyHp?: number;
  /** Multiplies every human's damage. */
  enemyDamage?: number;
  /** Multiplies a boss's health, on top of `enemyHp`. */
  bossHp?: number;
  /** Multiplies the souls (and so the experience) picked up during the run. */
  soulGain?: number;
  /** Multiplies market prices. */
  marketPrice?: number;
  /** Multiplies every room's enemy budget. */
  enemyBudget?: number;
  /** Added to the monster's max health as a fraction (-0.15 = 15% less). */
  monsterMaxHp?: number;
  /** False turns checkpoints off: a death sends the next run back to the start. */
  checkpoints?: boolean;
  /** Replaces `REINFORCEMENT_WAVE.chance`. */
  reinforcementChance?: number;
}

export interface AscensionRung {
  /** 1-based; also the key of its strings, `ascension.<level>.name` / `.desc`. */
  readonly level: number;
  readonly rule: AscensionRule;
}

/**
 * Ordered by how much a rung asks of the player, mildest first: early rungs tax
 * numbers the player barely sees, later ones take away safety nets.
 */
export const ASCENSION_RUNGS: readonly AscensionRung[] = [
  { level: 1, rule: { enemyHp: 1.15 } },
  { level: 2, rule: { soulGain: 0.85 } },
  { level: 3, rule: { enemyDamage: 1.12 } },
  { level: 4, rule: { marketPrice: 1.3 } },
  { level: 5, rule: { enemyBudget: 1.2 } },
  { level: 6, rule: { monsterMaxHp: -0.15 } },
  { level: 7, rule: { bossHp: 1.35 } },
  { level: 8, rule: { checkpoints: false } },
  { level: 9, rule: { reinforcementChance: 0.6 } },
  { level: 10, rule: { enemyHp: 1.15, enemyDamage: 1.12 } },
];

/**
 * Banked-souls bonus per rung, paid on the souls a run takes home, not on what
 * it picks up — rung 2's leaner harvest still bites inside the run, where the
 * souls are also experience. Rung 10 banks 2.5× what rung 0 would.
 */
export const ASCENSION_SOUL_BONUS_PER_RUNG = 0.15;
