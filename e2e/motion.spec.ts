import { expect, type Page, test } from '@playwright/test';

/**
 * Motion is smooth on any display, and the display has no say in the fight.
 *
 * The arena steps at 60 Hz. Drawn without in-between positions, a 144 Hz screen showed
 * every position two or three times and then a jump. What is checked here is where
 * things are actually put on the canvas, read back from its transform.
 */

const DEV = 'http://127.0.0.1:5174/';

interface Body {
  x: number;
  y: number;
  hp: number;
  draw(ctx: CanvasRenderingContext2D, world: unknown): void;
}

interface Harness {
  monster: Body;
  camera: { hitStop: number; x: number; y: number; visibleRect(padding: number): { x: number; w: number } };
  world: { time: number; humans: Body[]; arcs: unknown[]; rng: { getState(): number } };
  renderer: { terrain: { draw(ctx: CanvasRenderingContext2D, view: unknown): void } };
  cinema: { immortal: boolean };
  step(dt: number): void;
  debugFrame(ms: number): void;
  debugBeginRun(seed?: number): number;
  debugEnterKind(kind: string): boolean;
  debugGrantBoon(id: string): boolean;
}

async function openGame(page: Page): Promise<void> {
  await page.goto(DEV);
  await page.waitForFunction(() => 'samarkand' in window, null, { timeout: 20_000 });
}

/** Walk right for a moment and return where the monster was drawn on each frame, in world units. */
async function drawnPath(page: Page, hz: number, freezeAt = -1): Promise<number[]> {
  await openGame(page);
  return page.evaluate(
    ({ hz, freezeAt }) => {
      const game = (window as unknown as { samarkand: Harness }).samarkand;
      game.debugBeginRun(77);
      game.debugEnterKind('battle');
      game.cinema.immortal = true;
      // Nobody to bump into: a collision is a real change of speed, not a stutter.
      game.world.humans.length = 1;
      const monster = game.monster;

      let arena: DOMMatrix | null = null;
      const path: number[] = [];
      const terrain = game.renderer.terrain;
      const drawTerrain = terrain.draw.bind(terrain);
      terrain.draw = (ctx, view) => {
        arena = ctx.getTransform();
        drawTerrain(ctx, view);
      };
      const drawMonster = monster.draw.bind(monster);
      monster.draw = (ctx, world) => {
        path.push(monster.x + (ctx.getTransform().e - arena!.e) / arena!.a);
        drawMonster(ctx, world);
      };

      const key = (type: string): boolean => window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyD', bubbles: true }));
      key('keydown');
      // Up to walking speed first, then record a quarter of a second.
      for (let t = 0; t < 350; t += 1000 / hz) game.debugFrame(1000 / hz);
      path.length = 0;
      const frames = Math.round(hz / 4);
      for (let f = 0; f < frames; f++) {
        if (f === freezeAt) game.camera.hitStop = 0.05;
        game.debugFrame(1000 / hz);
      }
      key('keyup');
      terrain.draw = drawTerrain;
      return path;
    },
    { hz, freezeAt },
  );
}

const strides = (path: number[]): number[] => path.slice(1).map((x, i) => x - path[i]!);

for (const hz of [60, 90, 144, 240]) {
  test(`walking covers the same ground every frame at ${hz} Hz`, async ({ page }) => {
    const moved = strides(await drawnPath(page, hz));
    const average = moved.reduce((a, b) => a + b, 0) / moved.length;
    expect(average).toBeGreaterThan(0.1);
    for (const stride of moved) expect(Math.abs(stride / average - 1)).toBeLessThan(0.1);
  });
}

test('hit-stop holds the picture still and never throws it backwards', async ({ page }) => {
  const moved = strides(await drawnPath(page, 240, 10));
  expect(Math.min(...moved)).toBeGreaterThan(-0.001);
  expect(moved.filter((stride) => Math.abs(stride) < 0.001).length).toBeGreaterThan(5);
});

test('the simulation sees the camera where it is, not where it was drawn', async ({ page }) => {
  // Narrow enough that the view has to scroll after the monster.
  await page.setViewportSize({ width: 480, height: 800 });
  await openGame(page);
  const result = await page.evaluate(() => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    game.debugBeginRun(77);
    game.debugEnterKind('battle');
    game.cinema.immortal = true;
    const from = game.camera.x;
    let worst = 0;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD', bubbles: true }));
    for (let f = 0; f < 120; f++) {
      game.debugFrame(1000 / 144);
      const view = game.camera.visibleRect(0);
      worst = Math.max(worst, Math.abs(view.x + view.w / 2 - game.camera.x));
    }
    return { travelled: Math.abs(game.camera.x - from), worst };
  });
  expect(result.travelled).toBeGreaterThan(20);
  expect(result.worst).toBeLessThan(1e-6);
});

/** The same seed, fought for the same number of steps on a display of the given rate. */
async function fightAt(page: Page, hz: number): Promise<{ outcome: string; lightning: boolean }> {
  return page.evaluate((rate) => {
    const game = (window as unknown as { samarkand: Harness }).samarkand;
    game.debugBeginRun(20260813);
    game.debugEnterKind('battle');
    game.cinema.immortal = true;
    // Lightning is redrawn jagged on every frame it is visible, which is exactly the
    // kind of drawing that used to eat into the numbers the fight is decided by.
    game.debugGrantBoon('stormcrown');
    const first = game.world.humans[0]!;
    game.monster.x = first.x + 80;
    game.monster.y = first.y;
    // Within a jump of each other, so the lightning has somewhere to go.
    for (const [i, human] of game.world.humans.entries()) {
      human.x = first.x - i * 30;
      human.y = first.y + i * 30;
    }

    // Counted in steps, not milliseconds: the last partial step differs by design.
    const wanted = 240;
    let steps = 0;
    let lightning = false;
    const step = game.step.bind(game);
    game.step = (dt) => {
      if (steps++ >= wanted) return;
      step(dt);
      lightning ||= game.world.arcs.length > 0;
    };
    while (steps < wanted) game.debugFrame(1000 / rate);
    game.step = step;

    const bodies = [game.monster, ...game.world.humans].map((b) => `${b.x},${b.y},${b.hp}`);
    const outcome = [game.world.time, game.world.rng.getState(), game.camera.x, game.camera.y, ...bodies].join('|');
    return { outcome, lightning };
  }, hz);
}

test('the same fight plays out whatever the display refreshes at', async ({ page }) => {
  await openGame(page);
  const reference = await fightAt(page, 60);
  expect(reference.lightning, 'no lightning was drawn, so this proved nothing').toBe(true);
  for (const hz of [60, 30, 144]) expect((await fightAt(page, hz)).outcome, `${hz} Hz`).toBe(reference.outcome);
});
