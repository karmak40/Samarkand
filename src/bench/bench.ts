import type { Game } from '../game';

/**
 * Bench mode: how this phone copes with the game's heaviest minutes (`?bench`).
 *
 * Every frame-cost number the project had came from desktop engines. What matters is
 * a cheap Android phone, and the people who can hold one are not always the people
 * who can attach a profiler to it — so this is a page anyone can open on the device
 * and read a verdict off: open the web build with `?bench` in the phone's Chrome
 * (the Android WebView is the same engine), or build an APK with `VITE_BENCH=1`.
 *
 * It plays the scenes that cost the most, at the device's own resolution and pixel
 * ratio, for a fixed time each: a mid-cathedral room and the final boss with an
 * evolved monster (the most effects), then a late Horde arena (the most bodies). The
 * monster is made unkillable but not stronger — an empowered one would clear the room
 * in seconds and go on to measure an empty arena. It records two numbers per frame — the interval between frames, which is
 * what the player sees, and the game's own update+draw time, which is the part this
 * code controls — and reports percentiles, not averages: a phone that is smooth on
 * average and hitches every second is the one players call laggy.
 *
 * Lazily imported by `main.ts`, like reels: a player's bundle never carries it.
 */

interface BenchScene {
  label: string;
  seconds: number;
  start: (game: Game) => void;
}

const SCENES: readonly BenchScene[] = [
  {
    label: 'Собор, развитый монстр',
    seconds: 20,
    start: (g) => {
      g.startReelsScene(3, 5);
      g.reelsEvolve(8, 3);
    },
  },
  {
    label: 'Финальный босс',
    seconds: 20,
    start: (g) => {
      g.startReelsScene(3, 11);
      g.reelsEvolve(8, 3);
    },
  },
  {
    label: 'Орда 3, поздние волны',
    seconds: 30,
    start: (g) => {
      g.startReelsHorde(3);
      // Well into the clock, where the waves are densest — but not so far that the
      // arena ends inside the measurement.
      g.debugSkipHordeClock(150);
      g.reelsEvolve(8, 3);
    },
  },
];

/** Frames thrown away after a scene starts: shader warm-up and first-use allocations. */
const WARMUP_FRAMES = 30;

export interface FrameSummary {
  frames: number;
  p50: number;
  p95: number;
  p99: number;
  worst: number;
  /** Share of frames slower than one 60 Hz refresh (16.7 ms, plus a little jitter). */
  over60: number;
  /** ...and slower than a 30 Hz one — the frames a player feels as a stutter. */
  over30: number;
}

/** Percentiles of a list of frame times, in milliseconds. */
export function summarize(samples: readonly number[]): FrameSummary {
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  const at = (q: number): number => (n === 0 ? 0 : sorted[Math.min(n - 1, Math.floor(q * n))]!);
  const share = (limit: number): number => (n === 0 ? 0 : sorted.filter((v) => v > limit).length / n);
  return {
    frames: n,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    worst: n === 0 ? 0 : sorted[n - 1]!,
    over60: share(18),
    over30: share(34),
  };
}

/**
 * One word for the whole run, from the worst scene's numbers.
 *
 * The thresholds are what a player notices, not what a profiler would flag: at a p95
 * interval under 20 ms the game reads as smooth; up to 34 ms it is playable at a
 * steady 30; past that the stutter is visible in every fight.
 */
export function verdict(intervals: FrameSummary): 'smooth' | 'playable' | 'struggling' {
  if (intervals.p95 <= 20 && intervals.over30 < 0.01) return 'smooth';
  if (intervals.p95 <= 34 && intervals.over30 < 0.05) return 'playable';
  return 'struggling';
}

const VERDICT_TEXT = {
  smooth: 'Плавно — 60 кадров',
  playable: 'Играбельно — около 30 кадров',
  struggling: 'Тормозит — заметные рывки',
} as const;

interface SceneResult {
  label: string;
  interval: FrameSummary;
  cost: FrameSummary;
}

function deviceLine(): string {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return [
    `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio || 1}x`,
    `${nav.hardwareConcurrency ?? '?'} ядер`,
    nav.deviceMemory ? `${nav.deviceMemory} ГБ` : null,
    navigator.userAgent,
  ]
    .filter(Boolean)
    .join(' · ');
}

const STYLE = `
  #bench { position: fixed; inset: 0; z-index: 30; pointer-events: none; font: 13px/1.4 system-ui, sans-serif; color: #e8e2d4; }
  #bench .bar { position: absolute; left: 8px; right: 8px; top: 8px; padding: 6px 10px; background: rgba(13,12,16,0.85);
    border: 1px solid #2a2530; border-radius: 8px; font-variant-numeric: tabular-nums; }
  #bench .report { position: absolute; inset: 0; overflow-y: auto; background: #0d0c10; padding: 16px; pointer-events: auto; }
  #bench h1 { font: 600 16px Georgia, serif; letter-spacing: 0.15em; color: #c0343c; margin: 0 0 8px; }
  #bench .verdict { font-size: 20px; margin: 8px 0 12px; color: #f3d9a4; }
  #bench table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; margin-bottom: 12px; }
  #bench td, #bench th { padding: 3px 6px; border-bottom: 1px solid #2a2530; text-align: right; }
  #bench td:first-child, #bench th:first-child { text-align: left; }
  #bench .muted { color: #8b8578; font-size: 11px; word-break: break-word; }
  #bench button { background: #1b1920; color: #e8e2d4; border: 1px solid #36303d; border-radius: 6px; padding: 8px 12px; font: inherit; margin: 4px 6px 0 0; }
`;

export function startBench(game: Game): void {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);
  const root = document.createElement('div');
  root.id = 'bench';
  const bar = document.createElement('div');
  bar.className = 'bar';
  root.appendChild(bar);
  document.body.appendChild(root);

  // The game's own perf readout and tips would only get in the frame.
  game.cinema.active = true;
  game.cinema.immortal = true;

  const results: SceneResult[] = [];
  let scene = 0;
  let intervals: number[] = [];
  let costs: number[] = [];
  let frame = 0;
  let sceneStarted = 0;
  let last = 0;

  const begin = (): void => {
    SCENES[scene]!.start(game);
    intervals = [];
    costs = [];
    frame = 0;
    sceneStarted = 0;
  };

  const tick = (now: number): void => {
    if (last > 0) {
      frame++;
      if (frame > WARMUP_FRAMES) {
        if (sceneStarted === 0) sceneStarted = now;
        intervals.push(now - last);
        costs.push(game.lastFrameCostMs);
      }
    }
    last = now;

    const current = SCENES[scene]!;
    const elapsed = sceneStarted === 0 ? 0 : (now - sceneStarted) / 1000;
    bar.textContent = `Замер ${scene + 1}/${SCENES.length}: ${current.label} — ${Math.max(0, current.seconds - elapsed).toFixed(0)} с`;

    // A scene that ended early (the room was cleared before time) still counts what it
    // measured; re-entering would add a load hitch that is not part of playing.
    const inArena = game.inArena;
    if (elapsed >= current.seconds || (!inArena && sceneStarted !== 0)) {
      results.push({ label: current.label, interval: summarize(intervals), cost: summarize(costs) });
      scene++;
      if (scene >= SCENES.length) {
        report(root, bar, results);
        return;
      }
      begin();
      last = 0;
    }
    requestAnimationFrame(tick);
  };

  begin();
  requestAnimationFrame(tick);
}

function report(root: HTMLElement, bar: HTMLElement, results: readonly SceneResult[]): void {
  bar.remove();
  const worst = results.reduce((a, b) => (b.interval.p95 > a.interval.p95 ? b : a));
  const word = verdict(worst.interval);
  const fmt = (v: number): string => v.toFixed(1);
  const pct = (v: number): string => `${(v * 100).toFixed(1)}%`;

  const rows = results
    .map(
      (r) =>
        `<tr><td>${r.label}</td><td>${fmt(r.interval.p50)}</td><td>${fmt(r.interval.p95)}</td><td>${fmt(r.interval.p99)}</td>` +
        `<td>${pct(r.interval.over30)}</td><td>${fmt(r.cost.p50)}</td><td>${fmt(r.cost.p95)}</td></tr>`,
    )
    .join('');

  const text = [
    `Samarkand bench — ${VERDICT_TEXT[word]}`,
    deviceLine(),
    ...results.map(
      (r) =>
        `${r.label}: интервал p50 ${fmt(r.interval.p50)} / p95 ${fmt(r.interval.p95)} / p99 ${fmt(r.interval.p99)} мс, ` +
        `рывков >34 мс ${pct(r.interval.over30)}; кадр игры p50 ${fmt(r.cost.p50)} / p95 ${fmt(r.cost.p95)} мс (${r.interval.frames} кадров)`,
    ),
  ].join('\n');

  const report = document.createElement('div');
  report.className = 'report';
  report.innerHTML = `
    <h1>SAMARKAND · BENCH</h1>
    <div class="verdict">${VERDICT_TEXT[word]}</div>
    <table>
      <tr><th>Сцена</th><th>p50</th><th>p95</th><th>p99</th><th>&gt;34</th><th>игра p50</th><th>игра p95</th></tr>
      ${rows}
    </table>
    <p class="muted">Интервал между кадрами (то, что видит игрок) и время update+draw самой игры, мс.
      Если интервал намного больше времени игры, узкое место — композиция и GPU, а не код.</p>
    <p class="muted">${deviceLine()}</p>
    <button id="bench-copy">Скопировать</button><button id="bench-again">Ещё раз</button>
  `;
  root.appendChild(report);
  console.info(text);

  report.querySelector('#bench-copy')?.addEventListener('click', () => {
    void navigator.clipboard?.writeText(text).catch(() => undefined);
  });
  report.querySelector('#bench-again')?.addEventListener('click', () => window.location.reload());
}
