import { describe, expect, it } from 'vitest';
import { HORDE_TROPHIES } from '../balance';
import { RNG } from '../core/rng';
import { getCard } from './skills';
import { drawTrophies, FALLBACK_TROPHY_ID } from './trophies';

describe('horde trophies', () => {
  it('offers distinct trophies, the bottomless one only to fill a gap', () => {
    const rng = new RNG(11);
    for (let i = 0; i < 50; i++) {
      const picks = drawTrophies(rng, () => 0, 3);
      expect(picks).toHaveLength(3);
      expect(new Set(picks.map((c) => c.id)).size).toBe(3);
      expect(picks.map((c) => c.id)).not.toContain(FALLBACK_TROPHY_ID);
    }
  });

  it('never offers one at max stacks, and never comes up empty', () => {
    const maxed = (id: string): number => HORDE_TROPHIES.find((c) => c.id === id)!.maxStacks;
    const picks = drawTrophies(new RNG(1), maxed, 3);
    expect(picks.map((c) => c.id)).toEqual([FALLBACK_TROPHY_ID]);
  });

  it('shows up in the build sheet by id but is never a skill card', () => {
    for (const trophy of HORDE_TROPHIES) expect(getCard(trophy.id)).toBe(trophy);
  });
});
