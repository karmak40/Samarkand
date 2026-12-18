import { describe, expect, it } from 'vitest';
import { INTERSTITIAL, interstitialDue } from './ad-policy';

describe('interstitialDue', () => {
  const ready = {
    lifetimeRuns: 20,
    runsSinceLast: INTERSTITIAL.everyRuns,
    secondsSinceLast: Infinity,
    watchedRewarded: false,
  };

  it('plays once enough runs have passed', () => {
    expect(interstitialDue(ready)).toBe(true);
  });

  it('leaves a new player alone', () => {
    expect(interstitialDue({ ...ready, lifetimeRuns: INTERSTITIAL.minLifetimeRuns - 1 })).toBe(false);
  });

  it('waits for enough runs and enough time since the last one', () => {
    expect(interstitialDue({ ...ready, runsSinceLast: INTERSTITIAL.everyRuns - 1 })).toBe(false);
    expect(interstitialDue({ ...ready, secondsSinceLast: INTERSTITIAL.minSecondsBetween - 1 })).toBe(false);
  });

  it('never follows a rewarded ad the player chose to watch', () => {
    expect(interstitialDue({ ...ready, watchedRewarded: true })).toBe(false);
  });
});
