import { describe, expect, it } from 'vitest';
import { CARNAGE } from '../world/carnage';
import {
  afterNemesisSlain,
  afterNemesisWon,
  nemesisBounty,
  nemesisHpScale,
  nemesisName,
  newNemesis,
  sanitizeNemesis,
} from './nemesis';
import { TRIBUTE, tributeFor, tributeRate } from './tribute';
import { advanceStreak, liveStreak, newStreak, sanitizeStreak, STREAK, streakReward } from './streak';

describe('nemesis', () => {
  it('has a name, and the same seed always gives the same one', () => {
    const a = newNemesis(1234);
    expect(nemesisName(a).length).toBeGreaterThan(3);
    expect(nemesisName(a)).toBe(nemesisName(newNemesis(1234)));
  });

  it('comes back a rank higher, with one more win, when he outlives you', () => {
    const won = afterNemesisWon(newNemesis(7));
    expect(won.seed).toBe(7);
    expect(won.rank).toBe(2);
    expect(won.victories).toBe(1);
  });

  it('is replaced by a stronger stranger when he falls', () => {
    const next = afterNemesisSlain(newNemesis(7, 3));
    expect(next.seed).not.toBe(7);
    expect(next.rank).toBe(4);
    expect(next.victories).toBe(0);
  });

  it('stops climbing at the top rank', () => {
    let n = newNemesis(1, CARNAGE.nemesisMaxRank);
    n = afterNemesisWon(n);
    expect(n.rank).toBe(CARNAGE.nemesisMaxRank);
  });

  it('gets tougher and pays more with rank', () => {
    expect(nemesisHpScale(3)).toBeGreaterThan(nemesisHpScale(1));
    expect(nemesisBounty(3)).toBeGreaterThan(nemesisBounty(1));
  });

  it('reads a save defensively', () => {
    expect(sanitizeNemesis(null)).toBeNull();
    expect(sanitizeNemesis({ seed: 'x' })).toBeNull();
    expect(sanitizeNemesis({ seed: 5, rank: 99, victories: -3 })).toEqual({ seed: 5, rank: CARNAGE.nemesisMaxRank, victories: 0 });
  });
});

describe('tribute', () => {
  const hour = 3_600_000;

  it('pays nothing for a short absence or a clock running backwards', () => {
    expect(tributeFor((TRIBUTE.minAwayMinutes - 1) * 60_000, 10)).toBe(0);
    expect(tributeFor(-hour, 10)).toBe(0);
  });

  it('pays by the hour, and stops counting at the cap', () => {
    expect(tributeFor(2 * hour, 0)).toBe(Math.floor(2 * TRIBUTE.baseRate));
    expect(tributeFor(100 * hour, 0)).toBe(Math.floor(TRIBUTE.capHours * TRIBUTE.baseRate));
  });

  it('grows with how much the monster has hunted, up to a ceiling', () => {
    expect(tributeRate(10)).toBeGreaterThan(tributeRate(0));
    expect(tributeRate(100_000)).toBe(TRIBUTE.maxRate);
  });
});

describe('streak', () => {
  it('pays the first run of a day, more for each day in a row', () => {
    let s = newStreak();
    let r = advanceStreak(s, '2026-12-01', '2026-11-30');
    expect(r.reward).toBe(STREAK.base);
    s = r.state;
    r = advanceStreak(s, '2026-12-01', '2026-11-30');
    expect(r.reward).toBe(0);
    r = advanceStreak(s, '2026-12-02', '2026-12-01');
    expect(r.state.count).toBe(2);
    expect(r.reward).toBe(STREAK.base + STREAK.perDay);
  });

  it('starts over after a missed day, keeping the best', () => {
    const s = { day: '2026-12-01', count: 5, best: 5 };
    const r = advanceStreak(s, '2026-12-04', '2026-12-03');
    expect(r.state.count).toBe(1);
    expect(r.state.best).toBe(5);
    expect(liveStreak(s, '2026-12-04', '2026-12-03')).toBe(0);
    expect(liveStreak(s, '2026-12-02', '2026-12-01')).toBe(5);
  });

  it('caps the bonus', () => {
    expect(streakReward(100)).toBe(STREAK.max);
  });

  it('reads a save defensively', () => {
    expect(sanitizeStreak('x')).toEqual(newStreak());
    expect(sanitizeStreak({ day: '2026-12-01', count: 3.7, best: 1 })).toEqual({ day: '2026-12-01', count: 3, best: 3 });
  });
});
