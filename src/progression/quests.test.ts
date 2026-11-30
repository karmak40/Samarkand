import { describe, expect, it } from 'vitest';
import { RunStats } from '../stats/tracker';
import { advanceQuests, freshQuestState, getQuest, QUESTS, questsForDay, sanitizeQuestState } from './quests';

describe('daily quests', () => {
  it('deals the same three to everyone on a day, each measuring something different', () => {
    const a = questsForDay('2026-12-01');
    expect(a.map((q) => q.id)).toEqual(questsForDay('2026-12-01').map((q) => q.id));
    expect(a).toHaveLength(3);
    expect(new Set(a.map((q) => q.measure)).size).toBe(3);
    expect(questsForDay('2026-12-02').map((q) => q.id)).not.toEqual(a.map((q) => q.id));
  });

  it('adds runs up, pays a quest once and caps its progress', () => {
    const state = { day: 'd', ids: ['kills-150', 'streak-25'], progress: [0, 0], claimed: [false, false] };
    const run = new RunStats(1);
    run.totalKills = 100;
    run.bestKillStreak = 20;
    expect(advanceQuests(state, run, false)).toEqual([]);
    expect(state.progress).toEqual([100, 20]);
    // A streak is the day's best, not a sum.
    const done = advanceQuests(state, run, false);
    expect(done.map((q) => q.id)).toEqual(['kills-150']);
    expect(state.progress).toEqual([150, 20]);
    expect(advanceQuests(state, run, false)).toEqual([]);
  });

  it('counts the daily only when it was the daily', () => {
    const state = { day: 'd', ids: ['daily-1'], progress: [0], claimed: [false] };
    expect(advanceQuests(state, new RunStats(1), false)).toEqual([]);
    expect(advanceQuests(state, new RunStats(1), true)).toEqual([getQuest('daily-1')]);
  });

  it('starts the day over from a save of another day, and keeps today\'s progress', () => {
    const today = freshQuestState('2026-12-01');
    expect(sanitizeQuestState({ ...today, day: '2026-11-30' }, '2026-12-01').progress).toEqual([0, 0, 0]);
    const saved = { ...today, progress: [5, -3, 'x'], claimed: [true, false, 1] };
    const back = sanitizeQuestState(saved, '2026-12-01');
    expect(back.progress).toEqual([5, 0, 0]);
    expect(back.claimed).toEqual([true, false, false]);
  });

  it('has unique ids and positive rewards', () => {
    expect(new Set(QUESTS.map((q) => q.id)).size).toBe(QUESTS.length);
    for (const q of QUESTS) expect(q.reward).toBeGreaterThan(0);
  });
});
