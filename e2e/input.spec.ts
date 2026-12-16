import { expect, type Page, test } from '@playwright/test';

/**
 * A press is worth exactly one action, whatever the display does.
 *
 * Presses used to be read inside the fixed simulation step but cleared every rendered
 * frame. Above 60 Hz more than half of all dashes vanished, at 30 FPS one press spent
 * two charges, and anything pressed during hit-stop was lost at any frame rate. None of
 * that is visible from a test that only ever steps 1000/60.
 */

const DEV = 'http://127.0.0.1:5174/';

interface Harness {
  state: string;
  monster: {
    dashCharges: number;
    dashActive: number;
    dashRecharge: number;
    rageMeter: number;
    rageActive: number;
    stats: { get(stat: string): number };
  };
  camera: { hitStop: number };
  tracker: { dashesUsed: number; ragesUsed: number };
  cinema: { immortal: boolean };
  draw(delta: number): void;
  debugFrame(ms: number): void;
  debugBeginRun(seed?: number): number;
  debugEnterKind(kind: string): boolean;
}

interface Trial {
  key: 'Space' | 'KeyQ';
  hz: number;
  presses: number;
  /** Seconds of hit-stop in force when the key goes down. */
  hitStop?: number;
  charges?: number;
  /** Seconds of cooldown still to run on an empty dash when the key goes down. */
  cooldownLeft?: number;
  /** Leave the arena for another screen before the press can be answered. */
  interrupt?: boolean;
  /** A hit lands just after the press, freezing the cooldown it is waiting on. */
  hitStopAfter?: number;
  /** Press again this many frames after the first. */
  againAfter?: number;
}

async function openGame(page: Page): Promise<void> {
  await page.goto(DEV);
  await page.waitForFunction(() => 'samarkand' in window, null, { timeout: 20_000 });
}

/** Real key events, one press per trial, counting how many actions each produced. */
async function countActions(page: Page, trial: Trial): Promise<number[]> {
  return page.evaluate((t) => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    const key = (type: string): boolean => window.dispatchEvent(new KeyboardEvent(type, { code: t.key, bubbles: true }));
    const frame = (): void => game.debugFrame(1000 / t.hz);
    const used = (): number => (t.key === 'Space' ? game.tracker.dashesUsed : game.tracker.ragesUsed);

    // Thousands of frames, none of them looked at: painting each one is most of two
    // minutes in WebKit's software rasteriser and has no say in what a press does.
    game.draw = () => {};

    const results: number[] = [];
    for (let i = 0; i < t.presses; i++) {
      // A fresh arena each time: no trial inherits the last one's fight or leftovers.
      if (i % 20 === 0) {
        game.debugBeginRun(1000 + i);
        game.debugEnterKind('battle');
        game.cinema.immortal = true;
      }
      const monster = game.monster;
      monster.dashActive = 0;
      monster.rageActive = 0;
      game.camera.hitStop = 0;
      // Walks the press through every phase between a frame and a simulation step.
      game.debugFrame((i % 17) + 0.37);

      monster.dashCharges = t.charges ?? 1;
      monster.dashRecharge = 0;
      monster.rageMeter = 1;
      if (t.cooldownLeft !== undefined) {
        monster.dashCharges = 0;
        monster.dashRecharge = monster.stats.get('dashCooldown') - t.cooldownLeft;
      }
      game.camera.hitStop = t.hitStop ?? 0;

      const before = used();
      key('keydown');
      if (t.interrupt) {
        const arena = game.state;
        game.camera.hitStop = 1;
        frame();
        game.state = 'cards';
        frame();
        game.state = arena;
        game.camera.hitStop = 0;
      } else {
        frame();
      }
      key('keyup');
      for (let f = 1; f * (1000 / t.hz) < 350; f++) {
        if (f === 2 && t.hitStopAfter) game.camera.hitStop = t.hitStopAfter;
        if (f === t.againAfter) key('keydown');
        frame();
        if (f === t.againAfter) key('keyup');
      }
      results.push(used() - before);
    }
    return results;
  }, trial);
}

test.beforeEach(async ({ page }) => openGame(page));

for (const hz of [30, 60, 90, 144, 240]) {
  test(`one press is one dash at ${hz} Hz`, async ({ page }) => {
    const results = await countActions(page, { key: 'Space', hz, presses: 40, charges: 2 });
    expect(results).toEqual(Array(40).fill(1));
  });

  test(`one press is one rage at ${hz} Hz`, async ({ page }) => {
    const results = await countActions(page, { key: 'KeyQ', hz, presses: 40 });
    expect(results).toEqual(Array(40).fill(1));
  });
}

test('a press during hit-stop is answered when it ends', async ({ page }) => {
  // Longer than the buffer, which is the case that would expire if its clock ran.
  const results = await countActions(page, { key: 'Space', hz: 60, presses: 40, hitStop: 0.2 });
  expect(results).toEqual(Array(40).fill(1));
});

test('a press just before the charge lands still dashes, an early one does not', async ({ page }) => {
  const late = await countActions(page, { key: 'Space', hz: 60, presses: 20, cooldownLeft: 0.08 });
  expect(late).toEqual(Array(20).fill(1));
  const early = await countActions(page, { key: 'Space', hz: 60, presses: 20, cooldownLeft: 0.3 });
  expect(early).toEqual(Array(20).fill(0));
});

test('hit-stop holds the buffer as well as the cooldown it is waiting on', async ({ page }) => {
  const results = await countActions(page, { key: 'Space', hz: 60, presses: 20, cooldownLeft: 0.08, hitStopAfter: 0.1 });
  expect(results).toEqual(Array(20).fill(1));
});

test('a second press mid-dash follows on instead of being lost', async ({ page }) => {
  const results = await countActions(page, { key: 'Space', hz: 60, presses: 20, charges: 2, againAfter: 2 });
  expect(results).toEqual(Array(20).fill(2));
});

test('a press does not survive a trip to another screen', async ({ page }) => {
  const results = await countActions(page, { key: 'Space', hz: 60, presses: 20, interrupt: true });
  expect(results).toEqual(Array(20).fill(0));
});
