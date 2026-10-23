import { expect, type Page, test } from '@playwright/test';

/**
 * Synergies, in every engine: behaviours handed to the monster form their
 * synergies on the next frame, the run records them, and a fight with every
 * synergy's effect live runs without an error. Dev server, for the debug handle —
 * see `play.spec.ts`.
 */

const DEV = 'http://127.0.0.1:5174/';
/** See `play.spec.ts` for why the harness URL is passed in rather than imported. */
const AUTOPLAY_URL = '/dev/autoplay.js';

interface Snapshot {
  state: string;
  damage: number;
  synergies: string[];
  synergiesFormed: string[];
  frameErrors: number;
}

/** The debug handle, typed for this file only — see `horde.spec.ts` for why a cast. */
interface Harness {
  debugFrame(ms: number): void;
  debugSnapshot(): Snapshot;
  debugBeginRun(seed?: number, daily?: boolean): number;
  debugEnterKind(kind: string): boolean;
  debugGrantBehavior(flag: string): void;
  debugBuff(): void;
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

test('forms every synergy and fights with all of them live', async ({ page }) => {
  const errors = watchForErrors(page);
  await openGame(page);

  const { before, final } = await page.evaluate(async (url) => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    const bot = (await import(url)) as Autoplay;

    game.debugBeginRun(4242);
    game.debugEnterKind('battle');
    game.debugBuff();
    const before = game.debugSnapshot();

    // Every behaviour any recipe asks for: all eight synergies at once.
    for (const flag of [
      'explodeOnKill',
      'burningGround',
      'poisonCloud',
      'frostNova',
      'executeWeak',
      'fearOnKill',
      'terrorAura',
      'orbitingSpawn',
      'chainLightning',
      'curseOnHit',
      'bleedOnCrit',
      'devourCorpses',
    ]) {
      game.debugGrantBehavior(flag);
    }
    const final = bot.autoplay({ ticks: 400 }).final;
    return { before, final };
  }, AUTOPLAY_URL);

  expect(before.synergies).toEqual([]);
  expect(final.synergies).toHaveLength(8);
  // Formed once each, in the run's own record.
  expect([...final.synergiesFormed].sort()).toEqual([...final.synergies].sort());
  expect(final.damage).toBeGreaterThan(0);
  expect(final.frameErrors).toBe(0);
  expect(errors).toEqual([]);
});
