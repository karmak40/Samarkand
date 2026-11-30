/**
 * Store screenshots, straight off the canvas, at the sizes the stores ask for.
 *
 *   npm run dev                      (in one terminal)
 *   node dev/store-shots.js [base-url] [device-id ...]   (in another)
 *
 * Writes PNGs to `dev/shots/store/<device>/` (gitignored). Every shot is the game's
 * own backing store at an exact pixel size, set through the same fixed-viewport path
 * reels mode uses — no browser chrome, no scaling, no DOM. The HUD is left on (it is
 * what shows a store visitor this is a game, not a render), the touch stick and tips
 * are off (cinema mode).
 *
 * Needs the dev server, not the built bundle: it drives the game through the
 * dev-only `window.samarkand` handle and hand-steps frames, so a headless browser with
 * no real animation loop still gets a fight in full swing.
 *
 * Sizes (portrait):
 *  - Google Play phone: 1080×1920.
 *  - App Store iPhone 6.9": 1320×2868 — the one size App Store Connect requires;
 *    it scales it down for every smaller iPhone.
 *  - App Store iPad 13": 2064×2752 — required because the build targets iPad too.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const BASE = args.find((a) => a.startsWith('http')) ?? 'http://127.0.0.1:5173';
const ONLY = args.filter((a) => !a.startsWith('http'));
const OUT = new URL('./shots/store/', import.meta.url);

/** Logical frame × pixel ratio = the store's exact pixel size. */
const DEVICES = [
  { id: 'play-phone', width: 432, height: 768, pixelWidth: 1080, safe: { top: 8, right: 8, bottom: 8, left: 8 } },
  // Insets of a Dynamic Island iPhone, so the HUD sits where it would on the device.
  { id: 'ios-6.9', width: 440, height: 956, pixelWidth: 1320, safe: { top: 62, right: 0, bottom: 34, left: 0 } },
  { id: 'ios-ipad-13', width: 1032, height: 1376, pixelWidth: 2064, safe: { top: 24, right: 0, bottom: 20, left: 0 } },
];

/**
 * What a store visitor should see, in order: the hook (a fight at full tilt), then
 * the depth (evolution, bosses, the run map, the Horde, the bestiary). Each `setup`
 * runs in the page against the game. A fight is then played for `frames` ticks with
 * the monster steering into the nearest humans — a monster standing still in an
 * empty field is what the first draft of these looked like.
 */
const SHOTS = [
  { name: '01-village-rampage', frames: 720, fight: true, setup: (g) => { g.startReelsScene(1, 6); g.reelsEvolve(6, 2); g.reelsEmpower(); } },
  { name: '02-cathedral', frames: 720, fight: true, setup: (g) => { g.startReelsScene(3, 5); g.reelsEvolve(8, 3); g.reelsEmpower(); } },
  { name: '03-evolution', frames: 30, setup: (g) => { g.startReelsScene(2, 4); g.reelsEvolve(4, 1); g.debugOfferMutations(); } },
  { name: '04-final-boss', frames: 360, fight: true, setup: (g) => { g.startReelsScene(3, 11); g.reelsEvolve(10, 3); g.reelsEmpower(); } },
  { name: '05-war-camp', frames: 360, fight: true, setup: (g) => { g.startReelsScene(2, 7); g.reelsEvolve(6, 2); g.reelsEmpower(); } },
  { name: '06-horde', frames: 700, fight: true, setup: (g) => { g.startReelsHorde(3); g.debugSkipHordeClock(200); g.reelsEvolve(8, 3); g.reelsEmpower(); } },
  { name: '07-run-map', frames: 30, setup: (g) => { g.debugBeginRun(20261130); g.debugOpenMap(); } },
  { name: '08-bestiary', frames: 30, setup: (g) => { g.debugOpenScreen('bestiary'); } },
  { name: '09-title', frames: 90, setup: (g) => { g.debugOpenScreen('menu'); } },
];

/**
 * A profile that looks played: most of the bestiary met (the last few left as
 * question marks, so it still reads as something to fill), souls in the bank.
 */
async function seasonProfile(page) {
  await page.evaluate(async () => {
    const { BESTIARY_IDS } = await import('/src/progression/bestiary.ts');
    const g = window.samarkand;
    const l = g.meta.lifetime;
    BESTIARY_IDS.slice(0, BESTIARY_IDS.length - 4).forEach((id, i) => {
      l.killsByEnemy[id] = 40 + i * 7;
    });
    l.runs = 37;
    g.debugGrantSouls(1840);
  });
}

const browser = await chromium.launch();
try {
  for (const device of DEVICES.filter((d) => ONLY.length === 0 || ONLY.includes(d.id))) {
    const dir = new URL(`${device.id}/`, OUT);
    await mkdir(dir, { recursive: true });
    const page = await browser.newPage({ viewport: { width: device.width, height: device.height } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE);
    await page.waitForFunction(() => Boolean(window.samarkand));
    await seasonProfile(page);

    for (const shot of SHOTS) {
      const dataUrl = await page.evaluate(
        ({ device, setup, frames, fight }) => {
          const g = window.samarkand;
          Object.assign(g.cinema, { active: true, immortal: true, touchHud: true });
          g.setFixedViewport({ width: device.width, height: device.height, pixelWidth: device.pixelWidth, safe: device.safe });
          // Functions do not cross into the page; the setup travels as source.
          new Function('g', `(${setup})(g)`)(g);
          // Every fight also gets `reelsEmpower`: immortality only tops health up once a
          // tick, and in the cathedral one ballista bolt is more than a full bar.

          const held = new Set();
          const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
          const hold = (codes) => {
            for (const k of [...held]) if (!codes.includes(k)) { held.delete(k); key('keyup', k); }
            for (const k of codes) if (!held.has(k)) { held.add(k); key('keydown', k); }
          };
          for (let i = 0; i < frames; i++) {
            if (fight) {
              // Close to biting range of the nearest human and hold there; the
              // auto-attack does the rest.
              const s = g.debugSnapshot();
              const t = s.nearestEnemy;
              const codes = [];
              if (t && Math.hypot(t.x - s.x, t.y - s.y) > 60) {
                if (t.x - s.x > 14) codes.push('KeyD');
                else if (t.x - s.x < -14) codes.push('KeyA');
                if (t.y - s.y > 14) codes.push('KeyS');
                else if (t.y - s.y < -14) codes.push('KeyW');
              }
              hold(codes);
            }
            g.debugFrame(1000 / 60);
          }
          hold([]);
          return g.canvas.toDataURL('image/png');
        },
        { device, setup: shot.setup.toString(), frames: shot.frames, fight: Boolean(shot.fight) },
      );
      const file = new URL(`${shot.name}.png`, dir);
      await writeFile(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
      console.log(`${device.id}/${shot.name}.png`);
    }
    if (errors.length > 0) console.warn(`${device.id}: page errors\n  ${errors.join('\n  ')}`);
    await page.close();
  }
} finally {
  await browser.close();
}
