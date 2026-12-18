import { RNG } from '../core/rng';
import { type StatKey } from './stats';

/**
 * Omens: each land of a campaign run comes under a sign — a blood moon, a harvest
 * feast, a dry summer — that bends that land's fights one way for as long as it
 * lasts. Two runs through the same three lands then play differently even before
 * the cards do, and the map says so before the first fight.
 *
 * Same knobs as the week's rule on the daily (`weekly.ts`): enemy health, damage
 * and head count, plus stat modifiers on the monster — and the souls each kill
 * leaves, since an omen lasts a land rather than a run. Most trade something for
 * something; none is only a punishment.
 *
 * An omen is a pure function of the run's seed and the land, drawn from its own
 * stream rather than the run's, so it changes no map, room or card the seed made.
 * The daily has the week's rule instead and no omens.
 */
export interface Omen {
  readonly id: string;
  readonly enemyHp?: number;
  readonly enemyDamage?: number;
  /** Share of each room's spawn budget. */
  readonly enemyBudget?: number;
  /** Multiplier on the souls kills leave in this land. */
  readonly soulGain?: number;
  readonly monster?: readonly { key: StatKey; mult?: number; flat?: number }[];
  /** Banner and map colour. */
  readonly color: string;
}

export const OMENS: readonly Omen[] = [
  { id: 'bloodMoon', enemyDamage: 1.2, soulGain: 1.4, color: '#e0483f' },
  { id: 'harvest', enemyBudget: 1.3, soulGain: 1.2, color: '#e0b24a' },
  { id: 'plague', enemyHp: 0.8, enemyDamage: 1.12, color: '#9bc25a' },
  { id: 'crusade', enemyHp: 1.2, soulGain: 1.3, monster: [{ key: 'critChance', flat: 0.08 }], color: '#f2e6c2' },
  { id: 'drought', monster: [{ key: 'dmgFire', flat: 0.35 }], enemyDamage: 1.08, color: '#ff8a3d' },
  { id: 'winter', monster: [{ key: 'dmgFrost', flat: 0.35 }, { key: 'moveSpeed', mult: -0.08 }], color: '#9fd7ff' },
  { id: 'thunder', monster: [{ key: 'dmgLightning', flat: 0.35 }], enemyBudget: 1.1, color: '#c9b6ff' },
  { id: 'rumour', enemyHp: 0.9, enemyBudget: 0.85, soulGain: 0.85, color: '#b0a48a' },
];

/** Finished runs before omens start: the first hunts learn the plain rules. */
export const OMEN_MIN_RUNS = 3;

/** The omen over `land` in the run seeded `seed`. */
export function omenFor(seed: number, land: 1 | 2 | 3): Omen {
  const rng = new RNG((seed ^ Math.imul(land, 0x9e3779b1) ^ 0x0e3e75) >>> 0);
  // Skip a few draws: neighbouring seeds should not walk the list in step.
  rng.next();
  return OMENS[Math.floor(rng.next() * OMENS.length)] ?? OMENS[0]!;
}

/** Signed percentages for the map line: "+40% souls", "−20% their health". */
export function omenFacts(omen: Omen): Array<{ key: string; n: number }> {
  const facts: Array<{ key: string; n: number }> = [];
  const pct = (v: number): number => Math.round((v - 1) * 100);
  if (omen.soulGain !== undefined) facts.push({ key: 'souls', n: pct(omen.soulGain) });
  if (omen.enemyBudget !== undefined) facts.push({ key: 'crowd', n: pct(omen.enemyBudget) });
  if (omen.enemyHp !== undefined) facts.push({ key: 'hp', n: pct(omen.enemyHp) });
  if (omen.enemyDamage !== undefined) facts.push({ key: 'damage', n: pct(omen.enemyDamage) });
  for (const mod of omen.monster ?? []) {
    facts.push({ key: mod.key, n: Math.round((mod.flat ?? mod.mult ?? 0) * 100) });
  }
  return facts;
}
