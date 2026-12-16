import { describe, expect, it } from 'vitest';
import { HORDE_EVENT_CONFIG } from '../balance';
import { RNG } from '../core/rng';
import { edgeOf, flankEdge, HORDE_EVENT_KINDS, nextEventDelay, nextEventKind } from './hordeevents';

const BOUNDS = { x: 0, y: 0, w: 2400, h: 1100 };

describe('horde event scheduling', () => {
  it('never runs the same kind twice in a row', () => {
    const rng = new RNG(7);
    let last = nextEventKind(rng, null);
    for (let i = 0; i < 200; i++) {
      const next = nextEventKind(rng, last);
      expect(next).not.toBe(last);
      expect(HORDE_EVENT_KINDS).toContain(next);
      last = next;
    }
  });

  it('spaces events inside the configured interval', () => {
    const rng = new RNG(3);
    const [min, max] = HORDE_EVENT_CONFIG.intervalSeconds;
    for (let i = 0; i < 100; i++) {
      const delay = nextEventDelay(rng);
      expect(delay).toBeGreaterThanOrEqual(min);
      expect(delay).toBeLessThanOrEqual(max);
    }
  });
});

describe('flank edges', () => {
  it('names the nearest edge of a gate', () => {
    expect(edgeOf({ x: 90, y: 500 }, BOUNDS)).toBe('left');
    expect(edgeOf({ x: 2310, y: 500 }, BOUNDS)).toBe('right');
    expect(edgeOf({ x: 1200, y: 90 }, BOUNDS)).toBe('top');
    expect(edgeOf({ x: 1200, y: 1010 }, BOUNDS)).toBe('bottom');
  });

  it('comes from the side farthest from the monster', () => {
    const gates = [
      { x: 90, y: 300 },
      { x: 90, y: 800 },
      { x: 2310, y: 300 },
      { x: 2310, y: 800 },
    ];
    expect(flankEdge(gates, BOUNDS, { x: 200, y: 550 })).toBe('right');
    expect(flankEdge(gates, BOUNDS, { x: 2200, y: 550 })).toBe('left');
    expect(flankEdge([], BOUNDS, { x: 0, y: 0 })).toBeNull();
  });
});
