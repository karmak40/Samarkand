import { describe, expect, it } from 'vitest';
import {
  boardScore,
  hordeWeekKey,
  isBoardKey,
  playerName,
  rankBoard,
  recordSubmission,
  type StoredBoard,
  validateSubmission,
} from './board';
import { dailySeed } from './daily';

const NOW = Date.parse('2026-12-01T10:00:00Z');
const ok = {
  day: '2026-12-01',
  seed: dailySeed('2026-12-01'),
  player: 'abcdefghijkl1234',
  rooms: 9,
  kills: 300,
  seconds: 600,
  victory: false,
  species: 'spawn',
};

describe('board submissions', () => {
  it('accepts an honest run, today or from a run that crossed midnight', () => {
    expect(validateSubmission(ok, NOW)).toEqual(ok);
    const yesterday = { ...ok, day: '2026-11-30', seed: dailySeed('2026-11-30') };
    expect(validateSubmission(yesterday, NOW)).toEqual(yesterday);
  });

  it('rejects what could not have happened', () => {
    expect(validateSubmission({ ...ok, day: '2026-11-20' }, NOW)).toBe('wrong day');
    expect(validateSubmission({ ...ok, seed: 1 }, NOW)).toBe('wrong seed');
    expect(validateSubmission({ ...ok, player: 'x' }, NOW)).toBe('bad player');
    expect(validateSubmission({ ...ok, rooms: 99 }, NOW)).toBe('bad rooms');
    expect(validateSubmission({ ...ok, rooms: 30, seconds: 60 }, NOW)).toBe('too fast');
    expect(validateSubmission({ ...ok, kills: 15000, seconds: 300 }, NOW)).toBe('too many kills');
    expect(validateSubmission({ ...ok, victory: true, rooms: 3 }, NOW)).toBe('impossible victory');
    expect(validateSubmission(null, NOW)).toBe('not an object');
  });

  it('ranks a victory over any defeat, then rooms, then kills', () => {
    expect(boardScore({ ...ok, victory: true, rooms: 24 })).toBeGreaterThan(boardScore({ ...ok, rooms: 36 }));
    expect(boardScore({ ...ok, rooms: 10, kills: 0 })).toBeGreaterThan(boardScore({ ...ok, rooms: 9, kills: 9999 }));
    expect(boardScore({ ...ok, kills: 301 })).toBeGreaterThan(boardScore(ok));
  });

  it("keeps each player's best run only, and shows the viewer their rank", () => {
    const board: StoredBoard = {};
    expect(recordSubmission(board, ok)).toBe(true);
    expect(recordSubmission(board, { ...ok, rooms: 5 })).toBe(false);
    recordSubmission(board, { ...ok, player: 'zzzzzzzzzzzz9999', rooms: 12 });
    const view = rankBoard('2026-12-01', board, ok.player);
    expect(view.total).toBe(2);
    expect(view.rank).toBe(2);
    expect(view.entries[1]!.you).toBe(true);
    expect(view.entries[0]!.you).toBeUndefined();
  });

  it('names a player the same way every time, from a fixed vocabulary', () => {
    expect(playerName(ok.player)).toBe(playerName(ok.player));
    expect(playerName(ok.player)).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+ \d{3}$/);
  });
});

describe('the endless Horde board', () => {
  const week = hordeWeekKey(NOW);
  const stand = {
    mode: 'horde' as const,
    day: week,
    seed: 0,
    player: 'abcdefghijkl1234',
    rooms: 0,
    kills: 800,
    seconds: 900,
    victory: false,
    species: 'spawn',
    wave: 70,
  };

  it('accepts an honest stand this week, or last week for one that crossed Monday', () => {
    expect(validateSubmission(stand, NOW)).toEqual(stand);
    const lastWeek = { ...stand, day: hordeWeekKey(NOW - 7 * 86_400_000) };
    expect(validateSubmission(lastWeek, NOW)).toEqual(lastWeek);
  });

  it('rejects a stand that could not have happened', () => {
    expect(validateSubmission({ ...stand, day: '2026-12-01' }, NOW)).toBe('wrong week');
    expect(validateSubmission({ ...stand, wave: 500 }, NOW)).toBe('too many waves');
    expect(validateSubmission({ ...stand, kills: 30000, seconds: 900 }, NOW)).toBe('too many kills');
    expect(validateSubmission({ ...stand, wave: undefined }, NOW)).toBe('bad wave');
  });

  it('ranks the longer stand first, kills breaking a tie', () => {
    expect(boardScore({ ...stand, seconds: 901, kills: 0 })).toBeGreaterThan(boardScore({ ...stand, kills: 9999 }));
    expect(boardScore({ ...stand, kills: 801 })).toBeGreaterThan(boardScore(stand));
  });

  it('keeps the wave on the ranked row', () => {
    const board: StoredBoard = {};
    recordSubmission(board, stand);
    expect(rankBoard(week, board, stand.player).entries[0]).toMatchObject({ wave: 70, you: true });
  });

  it('tells a week key from a date and from anything else', () => {
    expect(isBoardKey(week)).toBe(true);
    expect(isBoardKey('2026-12-01')).toBe(true);
    expect(isBoardKey('w')).toBe(false);
    expect(isBoardKey('../etc')).toBe(false);
  });
});
