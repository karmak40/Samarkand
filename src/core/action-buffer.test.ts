import { describe, expect, it } from 'vitest';
import { ActionBuffer } from './action-buffer';

const WINDOW = 0.12;

/** One simulation step that either can or can't use a dash. Returns whether it did. */
function step(buffer: ActionBuffer, usable: boolean): boolean {
  if (!buffer.wants('dash') || !usable) return false;
  buffer.take('dash');
  return true;
}

describe('ActionBuffer', () => {
  it('keeps a press through frames that contain no step', () => {
    const buffer = new ActionBuffer(WINDOW);
    buffer.press('dash');
    // Far longer than the window: nothing has looked yet, so nothing has expired.
    for (let i = 0; i < 200; i++) buffer.age(1 / 144);
    expect(step(buffer, true)).toBe(true);
  });

  it('spends a press once, however many steps share the frame', () => {
    const buffer = new ActionBuffer(WINDOW);
    buffer.press('dash');
    expect([step(buffer, true), step(buffer, true)]).toEqual([true, false]);
  });

  it('forgives a press made just before it could be used', () => {
    const buffer = new ActionBuffer(WINDOW);
    buffer.press('dash');
    expect(step(buffer, false)).toBe(false);
    buffer.age(0.1);
    expect(step(buffer, true)).toBe(true);
  });

  it('drops a press that stayed unusable past the window', () => {
    const buffer = new ActionBuffer(WINDOW);
    buffer.press('dash');
    step(buffer, false);
    buffer.age(WINDOW + 0.001);
    expect(step(buffer, true)).toBe(false);
  });

  it('gives a repeated press a fresh window', () => {
    const buffer = new ActionBuffer(WINDOW);
    buffer.press('dash');
    step(buffer, false);
    buffer.age(0.1);
    buffer.press('dash');
    step(buffer, false);
    buffer.age(0.1);
    expect(step(buffer, true)).toBe(true);
  });

  it('keeps actions apart, and forgets all of them on clear', () => {
    const buffer = new ActionBuffer(WINDOW);
    buffer.press('dash');
    buffer.press('rage');
    buffer.take('dash');
    expect(buffer.wants('dash')).toBe(false);
    expect(buffer.wants('rage')).toBe(true);
    buffer.clear();
    expect(buffer.wants('rage')).toBe(false);
  });
});
