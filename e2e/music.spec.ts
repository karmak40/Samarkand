import { expect, type Page, test } from '@playwright/test';

/**
 * The score is the one thing the game loads from files, so what can break here and
 * nowhere else is the loading: a wrong path, a format the browser won't decode, a layer
 * that starts without its other half.
 */

const DEV = 'http://127.0.0.1:5174/';

interface Music {
  scene: string;
  playing: string[];
  levels: Record<string, number>;
}

interface Harness {
  meta: { settings: { analyticsAsked: boolean } };
  debugSnapshot(): { state: string; frameErrors: number; audio: { state: string }; music: Music };
  debugBeginRun(seed?: number): number;
  debugEnterKind(kind: string): boolean;
  debugOpenScreen(screen: 'menu'): void;
}

type Win = { samarkand: Harness };

const music = (page: Page): Promise<Music> =>
  page.evaluate(() => (window as unknown as Win).samarkand.debugSnapshot().music);

test('the score loads and follows the game', async ({ page }) => {
  await page.goto(DEV);
  await expect(page.locator('#boot')).toHaveClass(/gone/, { timeout: 15_000 });

  const decodes = await page.evaluate(() => document.createElement('audio').canPlayType('audio/mpeg') !== '');
  test.skip(!decodes, 'this build of the browser has no MP3 decoder');

  await page.mouse.click(5, 5);
  const audio = await page.evaluate(() => (window as unknown as Win).samarkand.debugSnapshot().audio.state);
  test.skip(audio === 'absent', 'no audio on this machine');

  await expect.poll(async () => (await music(page)).playing, { timeout: 30_000 }).toEqual(['menu']);
  await expect.poll(async () => (await music(page)).levels.menu, { timeout: 15_000 }).toBeGreaterThan(0.8);

  // Into a fight: both halves of the battle piece together, the menu theme gone.
  await page.evaluate(() => {
    const game = (window as unknown as Win).samarkand;
    game.meta.settings.analyticsAsked = true;
    game.debugBeginRun(7);
    game.debugEnterKind('battle');
  });
  await expect.poll(async () => (await music(page)).playing, { timeout: 30_000 }).toContain('fight');
  const fight = await music(page);
  expect(fight.scene).toBe('fight');
  expect(fight.playing).toContain('calm');
  await expect.poll(async () => (await music(page)).levels.fight, { timeout: 15_000 }).toBeGreaterThan(0.3);
  await expect.poll(async () => (await music(page)).levels.menu, { timeout: 15_000 }).toBeLessThan(0.1);

  await page.evaluate(() => (window as unknown as Win).samarkand.debugEnterKind('boss'));
  await expect.poll(async () => (await music(page)).playing, { timeout: 30_000 }).toContain('boss');

  expect(await page.evaluate(() => (window as unknown as Win).samarkand.debugSnapshot().frameErrors)).toBe(0);
});
