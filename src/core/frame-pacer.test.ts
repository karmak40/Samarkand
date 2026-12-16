import { describe, expect, it } from 'vitest';
import { FramePacer } from './frame-pacer';

interface Result {
  fps: number;
  /** Distinct numbers of refreshes between drawn frames: one value is an even rhythm. */
  rhythm: number[];
}

/** Run a display for a few seconds and report what was drawn once the pacer settled. */
function run(hz: number, cap: number, { jitter = 0, drawMs = 0, pacer = new FramePacer(), from = 0 } = {}): Result {
  const refresh = 1000 / hz;
  const drawn: number[] = [];
  let busyUntil = 0;
  for (let i = 0; i < hz * 4; i++) {
    const due = from + i * refresh;
    // A frame still being drawn when the display fires misses that refresh altogether.
    if (due < busyUntil) continue;
    // Deterministic wobble, the size a browser's timestamps really have.
    if (pacer.shouldDraw(due + Math.sin(i * 12.9) * jitter, cap)) {
      drawn.push(i);
      busyUntil = due + drawMs;
    }
  }
  const settled = drawn.filter((i) => i >= hz);
  const gaps = settled.slice(1).map((frame, i) => frame - settled[i]!);
  return { fps: settled.length / 3, rhythm: [...new Set(gaps)].sort() };
}

describe('FramePacer', () => {
  it.each([
    // [display, cap, drawn]
    [60, 60, 60],
    [90, 60, 90],
    [120, 60, 60],
    [144, 60, 72],
    [60, 30, 30],
    [90, 30, 30],
    [120, 30, 30],
    [30, 60, 30],
  ])('on a %i Hz display capped at %i draws %i, evenly', (hz, cap, fps) => {
    for (const jitter of [0, 0.8]) {
      const result = run(hz, cap, { jitter });
      expect(Math.abs(result.fps - fps)).toBeLessThan(1);
      expect(result.rhythm).toHaveLength(1);
    }
  });

  it('draws every refresh when there is no cap', () => {
    expect(run(144, 0).fps).toBeCloseTo(144, 0);
  });

  it('does not mistake a slow game for a slow display', () => {
    // 12 ms of drawing on a 120 Hz screen: every second refresh is all there is, and
    // the cap must not then skip some of those as well.
    expect(run(120, 60, { drawMs: 12 }).fps).toBeGreaterThan(59);
  });

  it('follows a display that changes its refresh rate', () => {
    const pacer = new FramePacer();
    expect(run(120, 60, { pacer }).fps).toBeCloseTo(60, 0);
    expect(run(60, 60, { pacer, from: 5000 }).fps).toBeCloseTo(60, 0);
    expect(run(120, 60, { pacer, from: 10_000 }).fps).toBeCloseTo(60, 0);
  });

  it('keeps drawing after a long gap and after the clock steps back', () => {
    const pacer = new FramePacer();
    run(120, 60, { pacer });
    expect(pacer.shouldDraw(90_000, 60)).toBe(true);
    expect(pacer.shouldDraw(1000, 60)).toBe(true);
  });
});
