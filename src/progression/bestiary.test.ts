import { describe, expect, it } from 'vitest';
import { HUMAN_ARCHETYPES, type HumanId } from '../entities/human';
import { BESTIARY_IDS, enemyBiome, isEnemyKnown } from './bestiary';

describe('the bestiary catalogue', () => {
  it('lists every enabled defender exactly once', () => {
    const enabled = Object.values(HUMAN_ARCHETYPES).filter((a) => a.enabled).map((a) => a.id);
    expect([...BESTIARY_IDS].sort()).toEqual([...enabled].sort());
  });

  it('puts defenders before bosses, each group in biome order', () => {
    const isBoss = (id: HumanId): boolean => HUMAN_ARCHETYPES[id].role === 'boss';
    const firstBoss = BESTIARY_IDS.findIndex(isBoss);
    expect(BESTIARY_IDS.slice(firstBoss).every(isBoss)).toBe(true);

    for (const group of [BESTIARY_IDS.slice(0, firstBoss), BESTIARY_IDS.slice(firstBoss)]) {
      const biomes = group.map(enemyBiome);
      expect(biomes).toEqual([...biomes].sort());
    }
  });

  it('places each boss in the act it closes', () => {
    expect(enemyBiome('inquisitor')).toBe(1);
    expect(enemyBiome('khagan')).toBe(2);
    expect(enemyBiome('bellringer')).toBe(3);
  });

  it('counts a kill as a meeting, for saves from before encounters were kept', () => {
    expect(isEnemyKnown({ enemiesMet: {}, killsByEnemy: {} }, 'knight')).toBe(false);
    expect(isEnemyKnown({ enemiesMet: { knight: 1 }, killsByEnemy: {} }, 'knight')).toBe(true);
    expect(isEnemyKnown({ enemiesMet: {}, killsByEnemy: { knight: 3 } }, 'knight')).toBe(true);
  });
});
