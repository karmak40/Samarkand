import { describe, expect, it } from 'vitest';
import { RNG } from '../core/rng';
import { CARNAGE, crowdSize, growthAt, planCrowd, settlementFalls } from './carnage';
import { generateRoom } from './roomgen';

describe('carnage crowd', () => {
  const plan = generateRoom(2, new RNG(42), 'battle', 1);

  it('fills a room with the size its depth calls for', () => {
    const crowd = planCrowd(plan, 2, 'seed');
    expect(crowd.length).toBeGreaterThan(crowdSize(2) * 0.8);
    expect(crowd.length).toBeLessThanOrEqual(crowdSize(2));
    expect(crowd.every((s) => s.id === 'peasant')).toBe(true);
  });

  it('is the same crowd every time the same room is entered', () => {
    expect(planCrowd(plan, 2, 'seed')).toEqual(planCrowd(plan, 2, 'seed'));
  });

  it('stands inside the arena, out of the houses and away from the entrance', () => {
    const b = plan.bounds;
    for (const s of planCrowd(plan, 2, 'seed')) {
      expect(s.x).toBeGreaterThan(b.x);
      expect(s.x).toBeLessThan(b.x + b.w);
      expect(s.y).toBeGreaterThan(b.y);
      expect(s.y).toBeLessThan(b.y + b.h);
      for (const building of plan.buildings) {
        const r = building.rect;
        expect(s.x > r.x && s.x < r.x + r.w && s.y > r.y && s.y < r.y + r.h).toBe(false);
      }
      // Clusters keep their centre this far out; their members may spill a little.
      const d = Math.hypot(s.x - plan.monsterStart.x, s.y - plan.monsterStart.y);
      expect(d).toBeGreaterThan(CARNAGE.minDistanceFromEntry - CARNAGE.clusterSpread - 1);
    }
  });

  it('caps the crowd deep in the run', () => {
    expect(crowdSize(200)).toBe(CARNAGE.crowdMax);
  });
});

describe('settlementFalls', () => {
  it('holds while anyone is still fighting', () => {
    expect(settlementFalls({ defendersAlive: 1, civiliansAlive: 0, civiliansAtStart: 30 })).toBe(false);
  });

  it('holds while too many of its people are alive, and falls once enough are not', () => {
    expect(settlementFalls({ defendersAlive: 0, civiliansAlive: 20, civiliansAtStart: 30 })).toBe(false);
    expect(settlementFalls({ defendersAlive: 0, civiliansAlive: 15, civiliansAtStart: 30 })).toBe(true);
  });

  it('falls with its last defender when there were no civilians', () => {
    expect(settlementFalls({ defendersAlive: 0, civiliansAlive: 0, civiliansAtStart: 0 })).toBe(true);
  });
});

describe('growthAt', () => {
  it('starts at full size, grows with level, and stops at the ceiling', () => {
    expect(growthAt(1)).toBe(1);
    expect(growthAt(5)).toBeGreaterThan(growthAt(2));
    expect(growthAt(500)).toBe(1 + CARNAGE.growthMax);
  });
});
