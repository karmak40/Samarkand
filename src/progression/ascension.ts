import { ASCENSION_RUNGS, ASCENSION_SOUL_BONUS_PER_RUNG } from '../balance';
import { t } from '../i18n';

/** The highest rung. Rung 0 is the plain campaign. */
export const MAX_ASCENSION = ASCENSION_RUNGS.length;

/**
 * Everything a run at a given rung does differently, folded from rungs 1..N.
 *
 * Multipliers compound (rung 10's extra health stacks on rung 1's), so a later
 * rung can repeat an earlier lever instead of needing a new one.
 */
export interface AscensionEffects {
  readonly level: number;
  readonly enemyHp: number;
  readonly enemyDamage: number;
  readonly bossHp: number;
  readonly soulGain: number;
  readonly marketPrice: number;
  readonly enemyBudget: number;
  readonly monsterMaxHp: number;
  readonly checkpoints: boolean;
  /** Null keeps the campaign's own reinforcement chance. */
  readonly reinforcementChance: number | null;
  /** Multiplies the souls a run banks at its end. */
  readonly soulReward: number;
}

/** Clamp anything — a save, a debug call — to a rung that exists. */
export function clampAscension(level: number): number {
  return Number.isFinite(level) ? Math.min(Math.max(0, Math.floor(level)), MAX_ASCENSION) : 0;
}

export function ascensionEffects(level: number): AscensionEffects {
  const rung = clampAscension(level);
  const e = {
    level: rung,
    enemyHp: 1,
    enemyDamage: 1,
    bossHp: 1,
    soulGain: 1,
    marketPrice: 1,
    enemyBudget: 1,
    monsterMaxHp: 0,
    checkpoints: true,
    reinforcementChance: null as number | null,
    soulReward: 1 + rung * ASCENSION_SOUL_BONUS_PER_RUNG,
  };
  for (const { level: l, rule } of ASCENSION_RUNGS) {
    if (l > rung) break;
    e.enemyHp *= rule.enemyHp ?? 1;
    e.enemyDamage *= rule.enemyDamage ?? 1;
    e.bossHp *= rule.bossHp ?? 1;
    e.soulGain *= rule.soulGain ?? 1;
    e.marketPrice *= rule.marketPrice ?? 1;
    e.enemyBudget *= rule.enemyBudget ?? 1;
    e.monsterMaxHp += rule.monsterMaxHp ?? 0;
    if (rule.checkpoints === false) e.checkpoints = false;
    if (rule.reinforcementChance !== undefined) e.reinforcementChance = rule.reinforcementChance;
  }
  return e;
}

export function ascensionRungName(level: number): string {
  return t(`ascension.${level}.name`);
}

/**
 * What a rung adds, with its numbers read off the balance table — so retuning a
 * rung can't leave seven languages quoting the old figure.
 */
export function ascensionRungDescription(level: number): string {
  const rule = ASCENSION_RUNGS.find((r) => r.level === level)?.rule ?? {};
  const percent = (factor: number | undefined): number => Math.round(Math.abs((factor ?? 1) - 1) * 100);
  return t(`ascension.${level}.desc`, {
    hp: percent(rule.enemyHp),
    dmg: percent(rule.enemyDamage),
    boss: percent(rule.bossHp),
    souls: percent(rule.soulGain),
    price: percent(rule.marketPrice),
    budget: percent(rule.enemyBudget),
    maxhp: Math.round(Math.abs(rule.monsterMaxHp ?? 0) * 100),
    chance: Math.round((rule.reinforcementChance ?? 0) * 100),
  });
}
