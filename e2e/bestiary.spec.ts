import { expect, type Page, test } from '@playwright/test';

/**
 * The bestiary, in every engine: a fight records who took the field, and the
 * screen — list, a met page, an unmet page — draws at desktop and phone sizes
 * without an error. Dev server, for the debug handle — see `play.spec.ts`.
 */

const DEV = 'http://127.0.0.1:5174/';

interface Snapshot {
  enemiesMet: string[];
  frameErrors: number;
}

/** The debug handle, typed for this file only — see `horde.spec.ts` for why a cast. */
interface Harness {
  debugFrame(ms: number): void;
  debugSnapshot(): Snapshot;
  debugBeginRun(seed?: number, daily?: boolean): number;
  debugEnterKind(kind: string): boolean;
  debugOpenScreen(screen: 'bestiary' | 'menu'): void;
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

for (const viewport of [
  { name: 'desktop', width: 1280, height: 720 },
  { name: 'phone', width: 375, height: 812 },
]) {
  test(`records who took the field and draws the bestiary on a ${viewport.name}`, async ({ page }) => {
    const errors = watchForErrors(page);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openGame(page);

    const result = await page.evaluate(() => {
      const game = (window as unknown as { samarkand: Harness }).samarkand;
      game.debugBeginRun(4242);
      game.debugEnterKind('battle');
      for (let i = 0; i < 10; i++) game.debugFrame(1000 / 60);
      const met = game.debugSnapshot().enemiesMet;

      game.debugOpenScreen('bestiary');
      for (let i = 0; i < 10; i++) game.debugFrame(1000 / 60);
      game.debugOpenScreen('menu');
      for (let i = 0; i < 5; i++) game.debugFrame(1000 / 60);
      return { met, frameErrors: game.debugSnapshot().frameErrors };
    });

    // The first settlement always fields someone.
    expect(result.met.length).toBeGreaterThan(0);
    expect(result.frameErrors).toBe(0);
    expect(errors).toEqual([]);
  });
}
