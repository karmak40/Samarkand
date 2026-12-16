import { describe, expect, it } from 'vitest';
import { nextGoal } from './goal';
import { UNLOCKS } from './unlocks';

describe('nextGoal', () => {
  const cheapest = [...UNLOCKS].sort((a, b) => a.price - b.price)[0]!;

  it('is the cheapest unlock on a fresh profile', () => {
    const goal = nextGoal(new Set(), 0);
    expect(goal?.price).toBe(cheapest.price);
    expect(goal?.have).toBe(0);
    expect(goal?.fraction).toBe(0);
    expect(goal?.affordable).toBe(false);
  });

  it('is stable between calls', () => {
    expect(nextGoal(new Set(), 10)?.unlock.id).toBe(nextGoal(new Set(), 10)?.unlock.id);
  });

  it('measures progress against the price, capped at full', () => {
    const half = nextGoal(new Set(), Math.floor(cheapest.price / 2));
    expect(half?.fraction).toBeGreaterThan(0.45);
    expect(half?.fraction).toBeLessThan(0.55);

    const rich = nextGoal(new Set(), cheapest.price * 10);
    expect(rich?.fraction).toBe(1);
    expect(rich?.have).toBe(cheapest.price);
    expect(rich?.affordable).toBe(true);
  });

  it('skips what is already owned', () => {
    const first = nextGoal(new Set(), 0)!;
    const second = nextGoal(new Set([first.unlock.id]), 0)!;
    expect(second.unlock.id).not.toBe(first.unlock.id);
    expect(second.price).toBeGreaterThanOrEqual(first.price);
  });

  it('is null once everything is owned', () => {
    expect(nextGoal(new Set(UNLOCKS.map((u) => u.id)), 0)).toBeNull();
  });
});

describe('the first rungs of the shop', () => {
  const prices = UNLOCKS.map((u) => u.price).sort((a, b) => a - b);

  it('puts a first purchase within reach of the second or third run', () => {
    // An early run pays ~30 souls; the cheapest thing must not take more than three of them.
    expect(prices[0]).toBeLessThanOrEqual(90);
  });

  it('is a ladder, not a single cheap item: several things under the old floor', () => {
    expect(prices.filter((p) => p < 225).length).toBeGreaterThanOrEqual(4);
  });

  it('leaves the bulk of the catalogue at full price', () => {
    expect(prices.filter((p) => p >= 225).length).toBeGreaterThan(prices.length * 0.8);
  });
});
