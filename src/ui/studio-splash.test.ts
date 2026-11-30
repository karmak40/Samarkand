import { describe, expect, it } from 'vitest';
import { splashWanted } from './studio-splash';

describe('when the studio splash shows', () => {
  it('shows on an ordinary launch', () => {
    expect(splashWanted('', false)).toBe(true);
  });

  it('stays out of the way of automated browsers and the studio modes', () => {
    expect(splashWanted('', true)).toBe(false);
    expect(splashWanted('?reels', false)).toBe(false);
    expect(splashWanted('?bench', false)).toBe(false);
    expect(splashWanted('?nosplash', false)).toBe(false);
  });

  it('can be forced on, even under automation', () => {
    expect(splashWanted('?splash', true)).toBe(true);
  });
});
