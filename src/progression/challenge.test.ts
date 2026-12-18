import { describe, expect, it } from 'vitest';
import { challengeFromQuery, challengeLink, challengeVerdict } from './challenge';
import { parseSeedLabel, seedLabel } from './daily';

describe('seed labels', () => {
  it('read back what they show', () => {
    for (const seed of [0, 1, 4242, 0x7fffffff, 0xffffffff]) expect(parseSeedLabel(seedLabel(seed))).toBe(seed);
  });

  it('forgive case and spaces, refuse junk', () => {
    expect(parseSeedLabel('  1fx 6jgg ')).toBe(parseSeedLabel('1FX6JGG'));
    expect(parseSeedLabel('')).toBeNull();
    expect(parseSeedLabel('ZZZZZZZZ')).toBeNull();
    expect(parseSeedLabel('ZZZZZZZ')).toBeNull(); // past 32 bits
  });
});

describe('challenge', () => {
  it('comes from a link, with the friend’s kills when it carries them', () => {
    expect(challengeFromQuery('?seed=000039U&k=147')).toEqual({ seed: parseSeedLabel('000039U'), kills: 147 });
    expect(challengeFromQuery('?seed=000039U')).toEqual({ seed: parseSeedLabel('000039U'), kills: null });
    expect(challengeFromQuery('?nosplash')).toBeNull();
    expect(challengeFromQuery('?seed=???')).toBeNull();
  });

  it('round-trips through the link it makes', () => {
    const link = challengeLink('https://example.com/play/', 4242, 88);
    expect(challengeFromQuery(new URL(link).search)).toEqual({ seed: 4242, kills: 88 });
  });

  it('says who won', () => {
    expect(challengeVerdict(10, 11)).toBe('won');
    expect(challengeVerdict(10, 10)).toBe('tied');
    expect(challengeVerdict(10, 9)).toBe('lost');
  });
});
