import { describe, expect, it } from 'vitest';
import { pickProfile, progressRank } from './cloud';

const profile = (runs: number, playtime: number, updatedAt: number): string =>
  JSON.stringify({ version: 9, lifetime: { runs, totalPlaytime: playtime }, updatedAt });

describe('choosing between the local and the cloud profile', () => {
  it('keeps the one with more runs, not the newer one', () => {
    // A reinstall boots, writes a fresh profile, and only then hears from the cloud.
    const fresh = profile(0, 0, 2_000);
    const veteran = profile(140, 90_000, 1_000);
    expect(pickProfile(fresh, veteran)).toBe('cloud');
    expect(pickProfile(veteran, fresh)).toBe('local');
  });

  it('breaks a tie in runs by playtime, then by time saved', () => {
    expect(pickProfile(profile(5, 100, 9), profile(5, 200, 1))).toBe('cloud');
    expect(pickProfile(profile(5, 100, 9), profile(5, 100, 1))).toBe('local');
  });

  it('never trades a readable profile for a broken or missing one', () => {
    const good = profile(3, 10, 1);
    expect(pickProfile(good, null)).toBe('local');
    expect(pickProfile(good, '{oops')).toBe('local');
    expect(pickProfile(null, good)).toBe('cloud');
    expect(pickProfile('garbage', good)).toBe('cloud');
  });

  it('does nothing when both copies are the same', () => {
    const p = profile(1, 1, 1);
    expect(pickProfile(p, p)).toBe('same');
    expect(pickProfile(null, null)).toBe('same');
  });

  it('reads a profile that predates a field as zero there', () => {
    expect(progressRank(JSON.stringify({ version: 1 }))).toEqual([0, 0, 0]);
  });
});
