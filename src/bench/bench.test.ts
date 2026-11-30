import { describe, expect, it } from 'vitest';
import { summarize, verdict } from './bench';

describe('frame-time summary', () => {
  it('reads percentiles off the sorted samples', () => {
    const samples = Array.from({ length: 100 }, (_, i) => i + 1); // 1..100 ms
    const s = summarize(samples);
    expect(s.frames).toBe(100);
    expect(s.p50).toBe(51);
    expect(s.p95).toBe(96);
    expect(s.p99).toBe(100);
    expect(s.worst).toBe(100);
    expect(s.over30).toBeCloseTo(0.66);
  });

  it('is all zeros with nothing measured', () => {
    expect(summarize([])).toEqual({ frames: 0, p50: 0, p95: 0, p99: 0, worst: 0, over60: 0, over30: 0 });
  });
});

describe('the verdict', () => {
  const steady = (ms: number, hitches = 0): number[] => [...Array<number>(1000 - hitches).fill(ms), ...Array<number>(hitches).fill(80)];

  it('calls a steady 60 smooth', () => {
    expect(verdict(summarize(steady(16.7)))).toBe('smooth');
  });

  it('calls a steady 30 playable', () => {
    expect(verdict(summarize(steady(33.3)))).toBe('playable');
  });

  it('calls a smooth average with frequent hitches struggling', () => {
    // p95 still lands on a 16.7 frame — the hitch share is what gives it away.
    expect(verdict(summarize(steady(16.7, 40)))).toBe('playable');
    expect(verdict(summarize(steady(16.7, 60)))).toBe('struggling');
  });
});
