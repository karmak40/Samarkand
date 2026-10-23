import { describe, expect, it } from 'vitest';
import { ASCENSION_RUNGS, ASCENSION_SOUL_BONUS_PER_RUNG, REINFORCEMENT_WAVE } from '../balance';
import { RNG } from '../core/rng';
import { generateRoom } from '../world/roomgen';
import { ascensionEffects, ascensionRungDescription, clampAscension, MAX_ASCENSION } from './ascension';

describe('the ascension ladder', () => {
  it('numbers its rungs 1..N with no gaps, so rung N is always the stack 1..N', () => {
    expect(ASCENSION_RUNGS.map((r) => r.level)).toEqual(
      Array.from({ length: MAX_ASCENSION }, (_, i) => i + 1),
    );
  });

  it('changes nothing on rung 0', () => {
    const e = ascensionEffects(0);
    expect(e).toMatchObject({
      enemyHp: 1,
      enemyDamage: 1,
      bossHp: 1,
      soulGain: 1,
      marketPrice: 1,
      enemyBudget: 1,
      monsterMaxHp: 0,
      checkpoints: true,
      reinforcementChance: null,
      soulReward: 1,
    });
  });

  it('only ever gets harder going up', () => {
    for (let level = 1; level <= MAX_ASCENSION; level++) {
      const below = ascensionEffects(level - 1);
      const here = ascensionEffects(level);
      expect(here.enemyHp).toBeGreaterThanOrEqual(below.enemyHp);
      expect(here.enemyDamage).toBeGreaterThanOrEqual(below.enemyDamage);
      expect(here.bossHp).toBeGreaterThanOrEqual(below.bossHp);
      expect(here.soulGain).toBeLessThanOrEqual(below.soulGain);
      expect(here.marketPrice).toBeGreaterThanOrEqual(below.marketPrice);
      expect(here.enemyBudget).toBeGreaterThanOrEqual(below.enemyBudget);
      expect(here.monsterMaxHp).toBeLessThanOrEqual(below.monsterMaxHp);
      if (!below.checkpoints) expect(here.checkpoints).toBe(false);
      // ...and pays more for it.
      expect(here.soulReward).toBeCloseTo(below.soulReward + ASCENSION_SOUL_BONUS_PER_RUNG);
    }
  });

  it('compounds a lever an upper rung repeats', () => {
    const top = ascensionEffects(MAX_ASCENSION);
    const product = ASCENSION_RUNGS.reduce((p, r) => p * (r.rule.enemyHp ?? 1), 1);
    expect(top.enemyHp).toBeCloseTo(product);
    expect(top.checkpoints).toBe(false);
  });

  it('keeps a banked run worth more on every rung, leaner harvest included', () => {
    for (let level = 1; level <= MAX_ASCENSION; level++) {
      const e = ascensionEffects(level);
      expect(e.soulGain * e.soulReward).toBeGreaterThan(1);
    }
  });

  it('clamps anything to a rung that exists', () => {
    expect(clampAscension(-3)).toBe(0);
    expect(clampAscension(2.7)).toBe(2);
    expect(clampAscension(99)).toBe(MAX_ASCENSION);
    expect(clampAscension(Number.NaN)).toBe(0);
    expect(ascensionEffects(99).level).toBe(MAX_ASCENSION);
  });

  it('quotes its own numbers rather than leaving a placeholder', () => {
    for (const { level } of ASCENSION_RUNGS) {
      expect(ascensionRungDescription(level)).not.toMatch(/\{\w+\}/);
    }
  });
});

describe('room pressure', () => {
  const count = (plan: ReturnType<typeof generateRoom>): number => plan.spawns.length;

  it('leaves a room untouched when no pressure is asked for', () => {
    const plain = generateRoom(6, new RNG(77), 'battle', 1);
    const empty = generateRoom(6, new RNG(77), 'battle', 1, {});
    expect(empty).toEqual(plain);
  });

  it('fields more defenders under a bigger budget', () => {
    let plain = 0;
    let crowded = 0;
    for (let seed = 1; seed <= 20; seed++) {
      plain += count(generateRoom(6, new RNG(seed), 'battle', 1));
      crowded += count(generateRoom(6, new RNG(seed), 'battle', 1, { enemyBudget: 1.5 }));
    }
    expect(crowded).toBeGreaterThan(plain);
  });

  it('calls reinforcements more often when the chance is raised', () => {
    const withBackup = (chance: number | undefined): number => {
      let n = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const plan = generateRoom(6, new RNG(seed), 'battle', 1, { reinforcementChance: chance });
        if (plan.reinforcements.length > 0) n++;
      }
      return n;
    };
    expect(REINFORCEMENT_WAVE.chance).toBeLessThan(1);
    expect(withBackup(1)).toBe(40);
    expect(withBackup(1)).toBeGreaterThan(withBackup(undefined));
  });
});
