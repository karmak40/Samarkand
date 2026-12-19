/**
 * The studio splash (Onyx Systems) before the game — the same one Swat Sturm opens with.
 *
 * A faceted onyx is drawn in light lines, its facets fill, a white vein sweeps
 * through it, a glint runs across and the stone strikes; then the wordmark closes in
 * from a wide spacing. About 3.7 seconds; any tap or key skips it. A port of
 * Swat Sturm's `IntroSequence.Splash.cs` from Unity's Painter2D to Canvas 2D: same
 * shape, same timeline, same shading — only the strike sound is synthesized here,
 * since this game's sound effects are never files.
 *
 * It is its own canvas over the game's rather than a game state: the game boots and
 * draws its first frames underneath, so the splash also hides the load instead of
 * adding to it. While it is up it swallows input, and keeps doing so for a moment
 * after it fades, so the tap that skipped it does not also press the menu under it.
 */

const LENGTH = 3.75;
const BACKGROUND = '#08090b';

const HEX: readonly (readonly [number, number])[] = [
  [0, -1],
  [0.866, -0.5],
  [0.866, 0.5],
  [0, 1],
  [-0.866, 0.5],
  [-0.866, -0.5],
];
const CORE: readonly [number, number] = [0, -0.14];
/** Facet i lies between HEX[i] and HEX[i+1]: lit from the upper right. */
const SHADE = [0.2, 0.135, 0.075, 0.105, 0.042, 0.062];
const LINE = [217, 222, 227] as const;
const VEIN = [237, 240, 242] as const;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const seg = (t: number, a: number, b: number): number => clamp01((t - a) / (b - a));
const smooth = (k: number): number => k * k * (3 - 2 * k);
const outCubic = (k: number): number => 1 - (1 - k) ** 3;
const inOut = (k: number): number => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const rgba = (c: readonly number[], a: number): string => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

interface MarkState {
  draw: number;
  facets: number;
  fill: number;
  vein: number;
  glint: number;
  flash: number;
}

/** The stone, centred on (cx, cy) with radius r, in the state `m` describes. */
function drawMark(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, m: MarkState): void {
  const s = r * 0.96;
  const P = (x: number, y: number): [number, number] => [cx + x * s, cy + y * s];
  const path = (pts: readonly (readonly [number, number])[], scale = 1): void => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => {
      const [px, py] = P(x * scale, y * scale);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
  };
  /** Fill a polygon clipped to the stone. */
  const fillInStone = (pts: readonly (readonly [number, number])[], style: string): void => {
    ctx.save();
    path(HEX);
    ctx.clip();
    ctx.fillStyle = style;
    path(pts);
    ctx.fill();
    ctx.restore();
  };

  // Soft glow behind the stone at the strike.
  if (m.flash > 0.01) {
    for (let g = 8; g >= 1; g--) {
      ctx.fillStyle = `rgba(204,217,242,${0.022 * m.flash})`;
      path(HEX, 1 + g * 0.035 * (1.5 - m.flash * 0.5));
      ctx.fill();
    }
  }

  // Facets, filling one after another round the stone.
  if (m.fill > 0) {
    for (let i = 0; i < 6; i++) {
      const k = clamp01(m.fill * 1.6 - i * 0.1);
      if (k <= 0) continue;
      const v = SHADE[i]! * 255;
      ctx.fillStyle = `rgba(${v * 0.95},${v},${Math.min(255, v * 1.15)},${k})`;
      path([HEX[i]!, HEX[(i + 1) % 6]!, CORE]);
      ctx.fill();
    }
  }

  // The vein: a gently tilted band sweeping in from the left, and a thin second stratum.
  if (m.vein > 0) {
    const xMax = -0.9 + 1.8 * m.vein;
    const band = (y0: number, slope: number, w: number): [number, number][] => [
      [-1.2, y0 + slope * -1.2],
      [xMax, y0 + slope * xMax],
      [xMax, y0 + slope * xMax + w],
      [-1.2, y0 + slope * -1.2 + w],
    ];
    fillInStone(band(-0.1, -0.28, 0.12), rgba(VEIN, 0.82));
    fillInStone(band(0.12, -0.28, 0.035), rgba(VEIN, 0.35));
  }

  // The glint: a bright diagonal streak across the facets, soft edges round a thin core.
  if (m.glint > 0 && m.glint < 1) {
    const c = -1.3 + 2.6 * m.glint;
    const a = Math.sin(m.glint * Math.PI);
    for (let g = 0; g < 3; g++) {
      const hw = 0.09 - g * 0.03;
      // x + 0.6·y between c − hw and c + hw
      fillInStone(
        [
          [c - hw + 0.72, -1.2],
          [c + hw + 0.72, -1.2],
          [c + hw - 0.72, 1.2],
          [c - hw - 0.72, 1.2],
        ],
        `rgba(255,255,255,${(0.12 + g * 0.1) * a})`,
      );
    }
  }

  // The whole stone lifts for a moment at the strike.
  if (m.flash > 0.01) {
    ctx.fillStyle = `rgba(255,255,255,${0.14 * m.flash})`;
    path(HEX);
    ctx.fill();
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Inner facet lines, from the core out.
  if (m.facets > 0.02) {
    ctx.strokeStyle = rgba(LINE, 0.5);
    ctx.lineWidth = Math.max(1, s * 0.008);
    for (const [hx, hy] of HEX) {
      ctx.beginPath();
      ctx.moveTo(...P(CORE[0], CORE[1]));
      ctx.lineTo(...P(CORE[0] + (hx - CORE[0]) * m.facets, CORE[1] + (hy - CORE[1]) * m.facets));
      ctx.stroke();
    }
  }

  // The outline: two strokes from the top round both sides, meeting at the bottom.
  if (m.draw > 0) {
    ctx.strokeStyle = rgba(LINE, 1);
    ctx.lineWidth = Math.max(1.5, s * 0.016);
    for (const idx of [
      [0, 1, 2, 3],
      [0, 5, 4, 3],
    ]) {
      let left = m.draw * 3;
      ctx.beginPath();
      ctx.moveTo(...P(...HEX[idx[0]!]!));
      for (let e = 0; e < 3 && left > 0; e++) {
        const f = Math.min(1, left);
        const [ax, ay] = HEX[idx[e]!]!;
        const [bx, by] = HEX[idx[e + 1]!]!;
        ctx.lineTo(...P(ax + (bx - ax) * f, ay + (by - ay) * f));
        left -= 1;
      }
      ctx.stroke();
    }
  }
}

/** Letters drawn one by one: `letterSpacing` on a canvas is too new to rely on. */
function spacedText(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, spacing: number): void {
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (text.length - 1);
  let x = cx - total / 2;
  [...text].forEach((ch, i) => {
    ctx.fillText(ch, x, y);
    x += widths[i]! + spacing;
  });
}

/**
 * The strike, synthesized: a low swell as the outline draws, then a struck crystal —
 * a few inharmonic partials with a fast decay and a click of noise on the attack.
 *
 * Its own short-lived context rather than the game's mixer, which is not unlocked
 * until the first tap. Where the platform will not start audio without a gesture
 * (a browser tab) the splash is simply silent; the phone shells allow it.
 */
function playStrike(volume: number): () => void {
  if (volume <= 0) return () => undefined;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return () => undefined;
  let ctx: AudioContext;
  try {
    ctx = new Ctor();
  } catch {
    return () => undefined;
  }
  void ctx.resume().catch(() => undefined);
  const out = ctx.createGain();
  out.gain.value = 0.55 * volume;
  out.connect(ctx.destination);
  const t0 = ctx.currentTime;

  // The swell, under the outline being drawn.
  const swell = ctx.createOscillator();
  const swellGain = ctx.createGain();
  swell.type = 'sine';
  swell.frequency.setValueAtTime(110, t0);
  swell.frequency.exponentialRampToValueAtTime(165, t0 + 1.2);
  swellGain.gain.setValueAtTime(0.0001, t0);
  swellGain.gain.exponentialRampToValueAtTime(0.18, t0 + 1.1);
  swellGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.5);
  swell.connect(swellGain).connect(out);
  swell.start(t0);
  swell.stop(t0 + 1.6);

  // The strike, 1.2 s after the swell began (1.6 s into the splash).
  const hit = t0 + 1.2;
  for (const [ratio, gain, decay] of [
    [1, 0.32, 2.2],
    [2.76, 0.16, 1.2],
    [5.4, 0.08, 0.6],
    [8.93, 0.04, 0.35],
  ] as const) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 659.25 * ratio;
    g.gain.setValueAtTime(0.0001, hit);
    g.gain.exponentialRampToValueAtTime(gain, hit + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, hit + decay);
    osc.connect(g).connect(out);
    osc.start(hit);
    osc.stop(hit + decay + 0.05);
  }
  const noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  const click = ctx.createBufferSource();
  const clickFilter = ctx.createBiquadFilter();
  const clickGain = ctx.createGain();
  click.buffer = noise;
  clickFilter.type = 'highpass';
  clickFilter.frequency.value = 3000;
  clickGain.gain.value = 0.25;
  click.connect(clickFilter).connect(clickGain).connect(out);
  click.start(hit);

  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    void ctx.close().catch(() => undefined);
  };
  window.setTimeout(close, 4500);
  return () => {
    // Cut short on a skip, with a quick fade rather than a click.
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    window.setTimeout(close, 400);
  };
}

/** Whether this launch shows the splash: automated browsers and the studio modes don't. */
export function splashWanted(search: string, webdriver: boolean): boolean {
  const q = new URLSearchParams(search);
  // `?splash` forces it — the way to look at it from an automated browser.
  if (q.has('splash')) return true;
  if (webdriver) return false;
  return !q.has('reels') && !q.has('bench') && !q.has('nosplash');
}

/**
 * Show the splash over the page. Resolves once it has faded and stopped swallowing
 * input. `volume` is the player's master volume (0 when muted).
 */
export function showStudioSplash(volume: number): Promise<void> {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    Object.assign(canvas.style, {
      position: 'fixed',
      inset: '0',
      width: '100%',
      height: '100%',
      zIndex: '50',
      background: BACKGROUND,
      transition: 'opacity 0.5s ease',
      touchAction: 'none',
    });
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d')!;

    let started = -1;
    let soundStarted = false;
    let stopSound: () => void = () => undefined;
    let ending = false;
    let done = false;

    // Swallow everything aimed at the game until the splash has gone and a beat after.
    const swallow = (e: Event): void => {
      e.stopImmediatePropagation();
      if (e.cancelable) e.preventDefault();
      if (e.type === 'keydown' || e.type === 'pointerdown') end(0.25);
    };
    const events = ['keydown', 'keyup', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend'];
    for (const type of events) window.addEventListener(type, swallow, { capture: true, passive: false });

    const end = (seconds: number): void => {
      if (ending) return;
      ending = true;
      if (seconds < 0.4) stopSound();
      canvas.style.transition = `opacity ${seconds}s ease`;
      canvas.style.opacity = '0';
      window.setTimeout(() => {
        done = true;
        canvas.remove();
        // The press that skipped must not land on the menu as well.
        window.setTimeout(() => {
          for (const type of events) window.removeEventListener(type, swallow, { capture: true });
          resolve();
        }, 300);
      }, seconds * 1000);
    };

    const frame = (now: number): void => {
      if (done) return;
      if (started < 0) started = now;
      const t = (now - started) / 1000;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = BACKGROUND;
      ctx.fillRect(0, 0, w, h);

      if (!soundStarted && t >= 0.4) {
        soundStarted = true;
        stopSound = playStrike(volume);
      }

      // Laid out in the original's units (a 270 px stone over a 66 px wordmark) and
      // scaled to fit whatever the screen is, portrait phone included.
      const k = Math.min(1.25, w / 420, h / 600);
      const markR = 135 * k;
      const blockH = 270 * k + 26 * k + 66 * k + 15 * k + 17 * k;
      const top = (h - blockH) / 2;
      const cx = w / 2;

      drawMark(ctx, cx, top + markR, markR, {
        draw: outCubic(seg(t, 0.4, 1.2)),
        facets: smooth(seg(t, 0.75, 1.35)),
        fill: smooth(seg(t, 0.9, 1.6)),
        vein: inOut(seg(t, 1.1, 1.7)),
        glint: seg(t, 1.6, 2.05),
        flash: t < 1.6 ? 0 : Math.exp(-(t - 1.6) * 5),
      });

      // The wordmark: letters close in from a wide spacing, the rule draws out,
      // SYSTEMS settles under it.
      const word = outCubic(seg(t, 1.8, 2.6));
      const onyxY = top + 270 * k + 26 * k + 33 * k;
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${66 * k}px "Arial Black", "Helvetica Neue", system-ui, sans-serif`;
      ctx.fillStyle = `rgba(237,240,242,${word})`;
      spacedText(ctx, 'ONYX', cx, onyxY, (46 + (16 - 46) * word) * k);

      const ruleW = 210 * k * outCubic(seg(t, 2.0, 2.7));
      const ruleY = onyxY + 33 * k + 2 * k;
      ctx.fillStyle = 'rgba(217,222,227,0.8)';
      ctx.fillRect(cx - ruleW / 2, ruleY, ruleW, Math.max(1, k));

      ctx.font = `500 ${17 * k}px system-ui, "Helvetica Neue", sans-serif`;
      ctx.fillStyle = `rgba(153,161,171,${smooth(seg(t, 2.2, 2.8))})`;
      spacedText(ctx, 'SYSTEMS', cx, ruleY + 12 * k + 8.5 * k, 14 * k);

      if (t >= LENGTH - 0.55) end(0.5);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}
