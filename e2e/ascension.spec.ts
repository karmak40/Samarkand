import { expect, type Page, test } from '@playwright/test';

/**
 * The ascension ladder, in every engine: a run on the top rung is built with the
 * ladder's rules and fought without errors, and the ladder screen draws at both
 * desktop and phone sizes. Dev server, for the debug handle — see `play.spec.ts`.
 */

const DEV = 'http://127.0.0.1:5174/';
/** See `play.spec.ts` for why the harness URL is passed in rather than imported. */
const AUTOPLAY_URL = '/dev/autoplay.js';

interface Snapshot {
  state: string;
  ascension: number;
  damage: number;
  maxHp: number;
  frameErrors: number;
}

/** The debug handle, typed for this file only — see `horde.spec.ts` for why a cast. */
interface Harness {
  debugFrame(ms: number): void;
  debugSnapshot(): Snapshot;
  debugBeginRun(seed?: number, daily?: boolean): number;
  debugEnterKind(kind: string): boolean;
  debugSetAscension(cleared: number, selected?: number): { available: number; selected: number };
  debugOpenScreen(screen: 'lifetime' | 'hordeMenu' | 'trials' | 'menu' | 'ascension'): void;
}

interface Autoplay {
  autoplay(options?: { ticks?: number }): { final: Snapshot; errors: string[] };
}

function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  return errors;
}

async function openGame(page: Page): Promise<void> {
  await page.goto(DEV);
  // Locally Playwright reuses whatever already listens on the dev port. When that is
  // another project's server, waiting for the debug handle just times out in silence.
  await expect(page.locator('canvas#stage'), `${DEV} is not serving Samarkand — free the port`).toHaveCount(1, {
    timeout: 10_000,
  });
  await page.waitForFunction(() => 'samarkand' in window, null, { timeout: 20_000 });
  await expect(page.locator('#boot')).toHaveClass(/gone/, { timeout: 15_000 });
}

test('plays the top rung with its rules in force', async ({ page }) => {
  const errors = watchForErrors(page);
  await openGame(page);

  const result = await page.evaluate(async (url) => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    const bot = (await import(url)) as Autoplay;

    // The same seed on rung 0 and on the top rung, so the body is the only variable.
    game.debugSetAscension(-1, 0);
    game.debugBeginRun(4242);
    const plain = game.debugSnapshot();

    const ladder = game.debugSetAscension(99, 99);
    game.debugBeginRun(4242);
    game.debugEnterKind('battle');
    const climbed = bot.autoplay({ ticks: 400 }).final;
    return { plain, ladder, climbed };
  }, AUTOPLAY_URL);

  expect(result.plain.ascension).toBe(0);
  expect(result.climbed.ascension).toBe(result.ladder.selected);
  expect(result.ladder.selected).toBe(result.ladder.available);
  // The frail-flesh rung is in the stack: the monster starts with less health.
  expect(result.climbed.maxHp).toBeLessThan(result.plain.maxHp);
  // Damage dealt, not kills: top-rung defenders can outlast a short fight.
  expect(result.climbed.damage).toBeGreaterThan(0);
  expect(result.climbed.frameErrors).toBe(0);
  expect(errors).toEqual([]);
});

for (const viewport of [
  { name: 'desktop', width: 1280, height: 720 },
  { name: 'phone', width: 375, height: 812 },
]) {
  test(`draws the ladder and the menu row on a ${viewport.name}`, async ({ page }) => {
    const errors = watchForErrors(page);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openGame(page);

    const frameErrors = await page.evaluate(() => {
      const game = (window as unknown as { samarkand: Harness }).samarkand;
      game.debugSetAscension(4, 3);
      for (const screen of ['menu', 'ascension'] as const) {
        game.debugOpenScreen(screen);
        for (let i = 0; i < 10; i++) game.debugFrame(1000 / 60);
      }
      return game.debugSnapshot().frameErrors;
    });

    expect(frameErrors).toBe(0);
    expect(errors).toEqual([]);
  });
}
