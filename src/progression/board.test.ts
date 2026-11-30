import { describe, expect, it } from 'vitest';
import { boardScore, playerName, rankBoard, recordSubmission, type StoredBoard, validateSubmission } from './board';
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
