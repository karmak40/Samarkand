import { describe, expect, it } from 'vitest';
import { bottomLane, boonLayout } from './hud';

/** Width the touch buttons take from each bottom corner, from `touchLayout`. */
const TOUCH_CORNER = 180;
/** Width the Rage meter (left) and build grid (right) take on a keyboard. */
const KEYBOARD_CORNER = 150;

function rowWidth(room: number, count: number): number {
  const { chipW, gap, perRow } = boonLayout(room, count);
  const inRow = Math.min(perRow, count);
  return inRow * chipW + (inRow - 1) * gap;
}

describe('bottom-centre lane', () => {
  for (const [width, touch] of [
    [375, true],
    [414, true],
    [844, true],
    [1024, true],
    [690, false],
    [820, false],
    [1280, false],
    [1920, false],
  ] as const) {
    it(`keeps the boss bar and forms off the corners at ${width}px${touch ? ' on glass' : ''}`, () => {
      const lane = bottomLane(width, touch);
      const corner = touch ? TOUCH_CORNER : KEYBOARD_CORNER;
      const left = (width - Math.min(560, lane.width)) / 2;
      if (lane.lift === 0) {
        expect(left).toBeGreaterThanOrEqual(corner);
        for (let count = 1; count <= 6; count++) {
          expect((width - rowWidth(lane.width, count)) / 2).toBeGreaterThanOrEqual(corner);
        }
      } else {
        // Raised over the corners instead: the bar's bottom edge, 60px up before the
        // lift, has to clear DASH (152px up) or the Rage meter's label (81px up).
        expect(60 + lane.lift).toBeGreaterThanOrEqual(touch ? 152 : 81);
      }
    });
  }
});

describe('temporary form chips', () => {
  it('never run past the edge of a phone, however many forms are up', () => {
    for (const room of [288, 343, 382, 600]) {
      for (let count = 1; count <= 8; count++) {
        const { chipW } = boonLayout(room, count);
        expect(chipW).toBeGreaterThanOrEqual(84);
        expect(rowWidth(room, count)).toBeLessThanOrEqual(room);
      }
    }
  });

  it('keep one row while it fits', () => {
    expect(boonLayout(1248, 4).perRow).toBe(4);
    expect(boonLayout(343, 4).perRow).toBe(3);
  });
});
