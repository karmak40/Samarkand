import { expect, type Page, test } from '@playwright/test';

/**
 * One seed is one run.
 *
 * The daily hunt puts everybody on the same seed and then ranks them against each other,
 * so whatever a player meets must come from the seed and from their own choices — not
 * from how the last fight went, which road they took, or what they picked in a menu.
 */

const DEV = 'http://127.0.0.1:5174/';

interface Rng {
  next(): number;
  getState(): number;
}

interface Harness {
  biome: number;
  runRng: Rng;
  runMap: { nodes: unknown[] };
  plansByNode: Map<number, unknown>;
  world: {
    rng: Rng;
    humans: Array<{ archetype: { id: string }; x: number; y: number; hp: number; side: number; alertDelay: number }>;
    buildings: Array<{ x: number; y: number; hiddenOccupants: number; seed: number }>;
  };
  meta: {
    settings: { carnage: boolean };
    selectedStartBiome: number;
    unlocked: Set<string>;
    checkpointDepth: number;
    checkpointBiome: number;
    has(category: string, id: string): boolean;
    recordCheckpoint(biome: number, depth: number, build: unknown): void;
  };
  skillPool: { draw(count: number, context: unknown): Array<{ id: string }> };
  monster: { stats: unknown };
  tracker: { roomsCleared: number; outcome: string };
  pendingMutations: Array<{ id: string }>;
  returnToMap(): void;
  debugOfferMutations(): void;
  cinema: { immortal: boolean };
  climbInto(biome: number): void;
  debugFrame(ms: number): void;
  debugBeginRun(seed?: number, daily?: boolean): number;
  debugLoadRoom(depth: number): void;
}

test.beforeEach(async ({ page }: { page: Page }) => {
  await page.goto(DEV);
  await page.waitForFunction(() => 'samarkand' in window, null, { timeout: 20_000 });
});

test('a room is the same however the fight before it went', async ({ page }) => {
  const rooms = await page.evaluate(() => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    // Classic rooms. Under Carnage a messenger who got away does change the next
    // room — more defenders, on purpose — so the invariant is the classic one.
    game.meta.settings.carnage = false;
    const secondRoom = (seed: number, framesInFirst: number): string => {
      game.debugBeginRun(seed);
      game.debugLoadRoom(0);
      game.cinema.immortal = true;
      for (let i = 0; i < framesInFirst; i++) game.debugFrame(1000 / 60);
      // What a longer, bloodier fight does to the sequence.
      for (let i = 0; i < framesInFirst; i++) game.world.rng.next();
      game.debugLoadRoom(1);
      return JSON.stringify([
        game.world.rng.getState(),
        game.world.buildings.map((b) => [b.x, b.y, b.hiddenOccupants, b.seed]),
        game.world.humans.map((h) => [h.archetype.id, h.x, h.y, h.hp, h.side, h.alertDelay]),
      ]);
    };
    return { quick: secondRoom(4242, 5), slow: secondRoom(4242, 90), other: secondRoom(4243, 5) };
  });
  expect(rooms.slow).toBe(rooms.quick);
  expect(rooms.other).not.toBe(rooms.quick);
});

test('the second and third biomes do not depend on the road through the first', async ({ page }) => {
  const acts = await page.evaluate(() => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    const climb = (seed: number, biome: number, rolls: number): string => {
      game.debugBeginRun(seed);
      // Mutations and curses rolled on the way, more of them on one road than another.
      for (let i = 0; i < rolls; i++) game.runRng.next();
      game.climbInto(biome);
      return JSON.stringify([game.runMap, [...game.plansByNode]]);
    };
    return [2, 3].map((biome) => ({ a: climb(99, biome, 0), b: climb(99, biome, 17), other: climb(100, biome, 0) }));
  });
  for (const { a, b, other } of acts) {
    expect(b).toBe(a);
    expect(other).not.toBe(a);
  }
});

test('the daily starts in the first biome whatever start the player prefers', async ({ page }) => {
  const started = await page.evaluate(() => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    const start = (preferred: number, daily: boolean): { biome: number; map: string } => {
      game.meta.selectedStartBiome = preferred;
      game.debugBeginRun(777, daily);
      return { biome: game.biome, map: JSON.stringify([game.runMap, [...game.plansByNode]]) };
    };
    return { fresh: start(1, true), veteran: start(3, true), campaign: start(3, false) };
  });
  expect(started.fresh.biome).toBe(1);
  expect(started.veteran).toEqual(started.fresh);
  // The preference still works where it belongs.
  expect(started.campaign.biome).toBe(3);
});

/** Cards and mutations offered early in a run, by profile: one that owns nothing, one that owns it all. */
async function offers(page: Page, daily: boolean): Promise<{ fresh: string[]; veteran: string[]; locked: string[] }> {
  return page.evaluate((isDaily) => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    const has = game.meta.has.bind(game.meta);
    const offered = (owned: boolean): string[] => {
      game.meta.unlocked.clear();
      game.meta.has = owned ? () => true : has;
      game.debugBeginRun(31337, isDaily);
      const ids: string[] = [];
      for (let i = 0; i < 40; i++) {
        const cards = game.skillPool.draw(3, { taken: new Map(), stats: game.monster.stats, depth: 8 });
        ids.push(...cards.map((card) => `card:${card.id}`));
        game.debugOfferMutations();
        ids.push(...game.pendingMutations.map((mutation) => `mutation:${mutation.id}`));
      }
      return ids;
    };
    const fresh = offered(false);
    const veteran = offered(true);
    game.meta.has = has;
    return { fresh, veteran, locked: fresh.filter((id) => !has(...(id.split(':') as [string, string]))) };
  }, daily);
}

test('the daily offers the same cards and mutations to a new profile and a finished one', async ({ page }) => {
  const { fresh, veteran, locked } = await offers(page, true);
  expect(fresh).toEqual(veteran);
  expect(locked.length, 'nothing locked was ever offered, so this proved nothing').toBeGreaterThan(0);
});

test('the campaign still offers only what the profile has bought', async ({ page }) => {
  const { fresh, veteran, locked } = await offers(page, false);
  expect(locked).toEqual([]);
  expect(fresh).not.toEqual(veteran);
});

test('a daily leaves the campaign checkpoint alone', async ({ page }) => {
  const result = await page.evaluate(() => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    const checkpoint = (): string => `${game.meta.checkpointBiome}:${game.meta.checkpointDepth}`;
    /** Clear a third room, then win outright, noting the checkpoint after each. */
    const play = (daily: boolean): string[] => {
      game.debugBeginRun(5150, daily);
      game.debugLoadRoom(5);
      game.tracker.roomsCleared = 3;
      game.returnToMap();
      const afterRoom = checkpoint();
      game.climbInto(3);
      game.debugLoadRoom(11);
      game.returnToMap();
      return [afterRoom, checkpoint()];
    };
    game.meta.recordCheckpoint(1, 3, null);
    const before = checkpoint();
    const daily = play(true);
    const afterDaily = game.tracker.outcome;
    return { before, daily, afterDaily, campaign: play(false) };
  });
  expect(result.afterDaily).toBe('victory');
  expect(result.daily).toEqual([result.before, result.before]);
  // The same two moments do move it in the campaign.
  expect(result.campaign[0]).not.toBe(result.before);
  expect(result.campaign[1]).toBe('1:0');
});
