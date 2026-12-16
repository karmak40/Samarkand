import { describe, expect, it } from 'vitest';
import { Camera } from '../core/camera';
import { drawOffset, MAX_STEP_TRAVEL, stepRemainder } from './motion';

const STEP = 1 / 60;

describe('stepRemainder', () => {
  it('runs from a whole step behind to none as the next step comes due', () => {
    expect(stepRemainder(0, STEP)).toBe(1);
    expect(stepRemainder(STEP / 4, STEP)).toBeCloseTo(0.75);
    expect(stepRemainder(STEP, STEP)).toBe(0);
  });

  it('stays in range when steps are owed or the clock ran backwards', () => {
    expect(stepRemainder(STEP * 3, STEP)).toBe(0);
    expect(stepRemainder(-STEP, STEP)).toBe(1);
  });
});

describe('drawOffset', () => {
  it('points back along the step', () => {
    expect(drawOffset({ x: 110, y: 50, stepFromX: 100, stepFromY: 54 }, 0.5)).toEqual({ x: -5, y: 2 });
  });

  it('draws something that has never been stepped where it is', () => {
    expect(drawOffset({ x: 900, y: 900, stepFromX: Number.NaN, stepFromY: Number.NaN }, 1)).toEqual({ x: 0, y: 0 });
  });

  it('cuts to the far end of a leap instead of sliding there', () => {
    const leap = { x: MAX_STEP_TRAVEL + 1, y: 0, stepFromX: 0, stepFromY: 0 };
    expect(drawOffset(leap, 1)).toEqual({ x: 0, y: 0 });
  });
});

describe('Camera draw offset', () => {
  it('moves what is drawn and leaves the answer to the simulation alone once cleared', () => {
    const camera = new Camera();
    camera.snapTo(400, 300);
    const simulated = camera.visibleRect(0);

    camera.setDrawOffset({ x: -6, y: 2 });
    expect(camera.visibleRect(0)).toEqual({ ...simulated, x: simulated.x - 6, y: simulated.y + 2 });
    expect(camera.worldToScreen(394, 302)).toEqual({ x: camera.viewW / 2, y: camera.viewH / 2 });
    expect(camera.screenToWorld(camera.viewW / 2, camera.viewH / 2)).toEqual({ x: 394, y: 302 });

    camera.setDrawOffset({ x: 0, y: 0 });
    expect(camera.visibleRect(0)).toEqual(simulated);
  });
});
