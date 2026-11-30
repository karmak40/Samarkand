import { beforeEach, describe, expect, it } from 'vitest';
import { RNG } from '../core/rng';
import { RunStats } from '../stats/tracker';
import { generateRunMap } from '../world/runmap';
import {
  clearSuspendedRun,
  loadSuspendedRun,
  parseSuspendedRun,
  saveSuspendedRun,
  SUSPEND_KEY,
  type SuspendedRun,
} from './suspend';

function sample(overrides: Partial<SuspendedRun> = {}): SuspendedRun {
  const tracker = new RunStats(42);
  tracker.roomsCleared = 4;
  return {
    version: 1,
    seed: 42,
    daily: false,
    dailyKey: '2026-11-30',
    ascension: 0,
    speciesId: 'spawn',
    biome: 1,
    difficultyBase: 0,
    totalRunRooms: 36,
    biomeStartDepth: 0,
    biomeRngState: 1,
    runRngState: 2,
    skillRngState: 3,
    worldRngState: 4,
    visitedNodes: [0, 3, 5],
    currentNodeId: 5,
    pendingNodeId: null,
    room: 4,
    build: { level: 4, xpIntoLevel: 12, souls: 30, skills: [{ id: 'x', stacks: 2 }], mutationIds: [], curseIds: [] },
    hp: 77,
    soulsThisRun: 55,
    marketMaxHp: [25],
    boonsTaken: 1,
    reviveAdUsed: false,
    tracker: tracker.serialize(),
    savedAt: 1,
    ...overrides,
  };
}

beforeEach(() => {
  globalThis.localStorage.clear();
});

describe('a suspended run', () => {
  it('survives the trip through storage unchanged', () => {
    const run = sample();
    saveSuspendedRun(run);
    expect(loadSuspendedRun()).toEqual(run);
  });

  it('is gone once cleared', () => {
    saveSuspendedRun(sample());
    clearSuspendedRun();
    expect(loadSuspendedRun()).toBeNull();
  });

  it('is rejected whole rather than half-restored', () => {
    expect(parseSuspendedRun(null)).toBeNull();
    expect(parseSuspendedRun('not json')).toBeNull();
    expect(parseSuspendedRun(JSON.stringify({ ...sample(), version: 2 }))).toBeNull();
    expect(parseSuspendedRun(JSON.stringify({ ...sample(), biome: 4 }))).toBeNull();
    expect(parseSuspendedRun(JSON.stringify({ ...sample(), hp: 0 }))).toBeNull();
    expect(parseSuspendedRun(JSON.stringify({ ...sample(), visitedNodes: ['a'] }))).toBeNull();
    expect(parseSuspendedRun(JSON.stringify({ ...sample(), runRngState: 1.5 }))).toBeNull();
    expect(parseSuspendedRun(JSON.stringify({ ...sample(), build: null }))).toBeNull();
    expect(parseSuspendedRun(JSON.stringify({ ...sample(), tracker: null }))).toBeNull();
  });

  it('keeps a fight being entered', () => {
    globalThis.localStorage.setItem(SUSPEND_KEY, JSON.stringify(sample({ pendingNodeId: 7 })));
    expect(loadSuspendedRun()?.pendingNodeId).toBe(7);
  });
});

describe('generator state', () => {
  it('resumes a sequence exactly where it stood', () => {
    const a = new RNG(1234);
    for (let i = 0; i < 17; i++) a.next();
    const b = new RNG(999);
    b.setState(a.getState());
    for (let i = 0; i < 50; i++) expect(b.next()).toBe(a.next());
  });

  it('regenerates the same map from a saved state', () => {
    const rng = new RNG(77);
    rng.next();
    const saved = rng.getState();
    const first = generateRunMap(12, rng.fork());

    const again = new RNG(1);
    again.setState(saved);
    const second = generateRunMap(12, again.fork());
    expect(second).toEqual(first);
  });
});

describe('run statistics', () => {
  it('round-trip, maps and sets included', () => {
    const stats = new RunStats(5);
    stats.elapsed = 123.5;
    stats.roomsCleared = 3;
    stats.recordEncounter('archer');
    stats.recordSynergy('funeral-pyre');
    stats.recordKill('archer', 'Archer', 'bite', 4);
    stats.recordSkill('fangs', 'Fangs', 'common');

    const restored = new RunStats(5);
    restored.restoreFrom(JSON.parse(JSON.stringify(stats.serialize())));

    expect(restored.elapsed).toBe(123.5);
    expect(restored.roomsCleared).toBe(3);
    expect([...restored.enemiesMet]).toEqual(['archer']);
    expect(restored.synergiesFormed).toEqual(['funeral-pyre']);
    expect(restored.totalKills).toBe(stats.totalKills);
    expect(restored.killList).toEqual(stats.killList);
    expect(restored.skillsTaken).toEqual(stats.skillsTaken);
  });

  it('ignore fields of the wrong shape instead of taking them', () => {
    const restored = new RunStats(5);
    restored.restoreFrom({ elapsed: 'lots', roomsCleared: 2, skillsTaken: 'nope', enemiesMet: [1] });
    expect(restored.elapsed).toBe(0);
    expect(restored.roomsCleared).toBe(2);
    expect(restored.skillsTaken).toEqual([]);
    expect(restored.enemiesMet.size).toBe(0);
  });
});
