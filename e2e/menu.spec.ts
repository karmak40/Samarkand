import { expect, type Page, test } from '@playwright/test';

/**
 * The two promises of the title screen: an interrupted hunt can be continued, and a new
 * game always starts from the first level — whatever the profile had going before.
 */

const DEV = 'http://127.0.0.1:5174/';

interface Harness {
  biome: number;
  roomIndex: number;
  resumableRun: { biome: number; room: number } | null;
  menuView: { page: string; confirm: { souls: boolean } | null };
  monster: { level: number; soulsThisRun: number };
  runMap: { nodes: Array<{ id: number; depth: number; kind: string }> };
  enterNode(nodeId: number): void;
  returnToMap(): void;
  meta: {
    souls: number;
    lifetime: { runs: number };
    settings: { analyticsAsked: boolean };
    deepestBiomeReached: number;
    selectedStartBiome: number;
    hasCheckpoint: boolean;
    recordCheckpoint(biome: number, depth: number, build: unknown): void;
  };
  debugFrame(ms: number): void;
  debugSnapshot(): { state: string; frameErrors: number };
  debugBeginRun(seed?: number): number;
  debugEnterKind(kind: string): boolean;
  debugOpenScreen(screen: 'menu'): void;
}

/** Where things are on the title screen at 1280x720. */
const FIRST = { x: 640, y: 285 };
const SECOND = { x: 640, y: 345 };
const CONFIRM_YES = { x: 737, y: 375 };
const CONFIRM_NO = { x: 543, y: 375 };

async function click(page: Page, at: { x: number; y: number }): Promise<void> {
  await page.evaluate(({ x, y }) => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    const canvas = document.getElementById('stage')!;
    for (const type of ['mousemove', 'mousedown']) {
      canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }));
    }
    game.debugFrame(16);
    window.dispatchEvent(new MouseEvent('mouseup', { button: 0 }));
    game.debugFrame(16);
  }, at);
}

async function look(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    const { state, frameErrors } = game.debugSnapshot();
    return {
      state,
      frameErrors,
      biome: game.biome,
      room: game.roomIndex,
      level: game.monster?.level,
      confirm: game.menuView.confirm,
      checkpoint: game.meta.hasCheckpoint,
      souls: Math.floor(game.meta.souls),
      runs: game.meta.lifetime.runs,
    };
  });
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(DEV);
  await page.waitForFunction(() => 'samarkand' in window, null, { timeout: 20_000 });
  await expect(page.locator('#boot')).toHaveClass(/gone/, { timeout: 15_000 });
});

/** A profile that died in the second land, with a checkpoint there and a taste for it. */
async function withCheckpoint(page: Page): Promise<void> {
  await page.evaluate(() => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    game.meta.lifetime.runs = 5;
    game.meta.settings.analyticsAsked = true;
    game.meta.deepestBiomeReached = 2;
    game.meta.selectedStartBiome = 2;
    const build = { level: 6, xpIntoLevel: 0, souls: 0, skills: [], mutationIds: [], curseIds: [] };
    game.meta.recordCheckpoint(2, 3, build);
    game.debugOpenScreen('menu');
    game.debugFrame(16);
  });
}

test('continue picks up the checkpoint', async ({ page }) => {
  await withCheckpoint(page);
  await click(page, FIRST);
  expect(await look(page)).toMatchObject({ biome: 2, level: 6, frameErrors: 0 });
});

test('a new game starts from the first level, after asking', async ({ page }) => {
  await withCheckpoint(page);

  await click(page, SECOND);
  expect(await look(page)).toMatchObject({ state: 'menu', confirm: { souls: false }, checkpoint: true });
  await click(page, CONFIRM_NO);
  expect(await look(page)).toMatchObject({ state: 'menu', confirm: null, checkpoint: true });

  await click(page, SECOND);
  await click(page, CONFIRM_YES);
  const started = await look(page);
  expect(started.state).not.toBe('menu');
  expect(started).toMatchObject({ biome: 1, room: 0, checkpoint: false, confirm: null, frameErrors: 0 });
});

test('starting over an unfinished hunt banks its souls', async ({ page }) => {
  const before = await page.evaluate(() => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    game.meta.lifetime.runs = 5;
    game.meta.settings.analyticsAsked = true;
    game.debugBeginRun(4242);
    game.monster.soulsThisRun = 40;
    game.debugEnterKind('battle');
    game.debugOpenScreen('menu');
    game.debugFrame(16);
    return { souls: Math.floor(game.meta.souls), resumable: game.resumableRun };
  });
  expect(before.resumable).not.toBeNull();

  await click(page, SECOND);
  expect(await look(page)).toMatchObject({ state: 'menu', confirm: { souls: true }, souls: before.souls });
  await click(page, CONFIRM_YES);

  const after = await look(page);
  expect(after.state).not.toBe('menu');
  expect(after.state).not.toBe('results');
  expect(after).toMatchObject({ biome: 1, room: 0, runs: 6, frameErrors: 0 });
  expect(after.souls as number).toBeGreaterThanOrEqual(before.souls + 40);
});

/** The way out on the pause screen, at 1280x720. */
const PAUSE_LEAVE = { x: 640, y: 448 };
/** The button under the map. */
const MAP_LEAVE = { x: 640, y: 693 };

async function pause(page: Page): Promise<void> {
  await page.evaluate(() => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
    game.debugFrame(16);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Escape', key: 'Escape', bubbles: true }));
    game.debugFrame(16);
  });
}

async function startHunt(page: Page): Promise<void> {
  await page.evaluate(() => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    game.meta.lifetime.runs = 1;
    game.meta.settings.analyticsAsked = true;
    game.debugBeginRun(4242);
    game.monster.soulsThisRun = 40;
    game.debugFrame(16);
    game.debugFrame(16);
  });
}

test('leaving from the map keeps the hunt, through a reload too', async ({ page }) => {
  await startHunt(page);
  // A hunt opens in its first fight; the map comes after it.
  await page.evaluate(() => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    game.returnToMap();
    game.debugFrame(16);
  });
  expect(await look(page)).toMatchObject({ state: 'map' });
  await click(page, MAP_LEAVE);
  // Not scored: no run counted, no souls banked, and the hunt is there to go back to.
  expect(await look(page)).toMatchObject({ state: 'menu', runs: 1, souls: 0, frameErrors: 0 });

  await page.reload();
  await expect(page.locator('#boot')).toHaveClass(/gone/, { timeout: 15_000 });
  await click(page, FIRST);
  expect(await look(page)).toMatchObject({ state: 'map', biome: 1, frameErrors: 0 });
  expect(await page.evaluate(() => (window as unknown as { samarkand: Harness }).samarkand.monster.soulsThisRun)).toBe(40);
});

test('leaving a fight from the pause screen returns to that fight', async ({ page }) => {
  await startHunt(page);
  await page.evaluate(() => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    // The way a player goes in, so the snapshot is written as it is for one.
    const { runMap } = game;
    game.enterNode(runMap.nodes.find((n) => n.depth === 0 && n.kind === 'battle')!.id);
    game.debugFrame(16);
  });
  const fight = await look(page);
  expect(fight.state).toBe('playing');

  await pause(page);
  expect(await look(page)).toMatchObject({ state: 'pause' });
  await click(page, PAUSE_LEAVE);
  expect(await look(page)).toMatchObject({ state: 'menu', runs: 1 });

  await click(page, FIRST);
  expect(await look(page)).toMatchObject({ state: 'playing', room: fight.room, runs: 1, frameErrors: 0 });
});
