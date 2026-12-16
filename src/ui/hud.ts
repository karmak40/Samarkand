import { RAGE_TUNING } from '../balance';
import { DAMAGE_INFO } from '../combat/damage';
import { STATUS_DEFS } from '../combat/status';
import { clamp, TAU } from '../core/math';
import type { Monster } from '../entities/monster';
import { t } from '../i18n';
import { RARITY, type SkillCard } from '../progression/skills';
import type { RunStats } from '../stats/tracker';
import { type CoachCard, drawCoach } from './tutorial';
import { formatNumber, formatTime, PALETTE, rect, type Ui } from './widgets';

export interface HudState {
  monster: Monster;
  /** Label of the key bound to Rage, for the meter's "ready" hint. */
  rageKey?: string;
  tracker: RunStats;
  roomIndex: number;
  totalRooms: number;
  roomName: string;
  humansAlive: number;
  humansTotal: number;
  cleared: boolean;
  skills: Array<{ card: SkillCard; stacks: number }>;
  /** 0..1, drives the red screen edge when hurt. */
  hurtFlash: number;
  /** Seconds since the run started, for anything on the HUD that pulses. */
  elapsed: number;
  /** The tutorial lesson on screen this frame, if any. */
  coach: CoachCard | null;
  bossName: string | null;
  bossHealth: number;
  /** Whether the player is on the on-screen stick rather than a keyboard. */
  touchActive: boolean;
  /** Present only for a Horde run — replaces the room-progress readout with a
   *  survival countdown and wave counter. */
  survival?: SurvivalHud;
  /** Replaces "room i / n" — the boss rush counts bosses instead. */
  progressLabel?: string;
}

export interface SurvivalHud {
  elapsed: number;
  /** Seconds to survive; 0 for the endless arena, which shows time survived instead. */
  target: number;
  wave: number;
  warning: boolean;
  elite: boolean;
  /** 0..1 towards the next wave — the endless arena's bar, having no target to fill. */
  nextWave?: number;
  /** An arena event announced or running. */
  objective?: { label: string; incoming: boolean } | null;
}

/** The survival bar's fill: the clock against the target, or the next wave when endless. */
function survivalFraction(survival: SurvivalHud): number {
  if (survival.target > 0) return clamp(survival.elapsed / survival.target, 0, 1);
  return clamp(survival.nextWave ?? 0, 0, 1);
}

/** "3:09 left", or "survived 14:02" in the endless arena. */
function survivalClock(survival: SurvivalHud): string {
  if (survival.target > 0) return t('horde.timeLeft', { time: formatTime(Math.max(0, survival.target - survival.elapsed)) });
  return t('horde.survived', { time: formatTime(survival.elapsed) });
}

/** The arena event line, pulsing while it is only announced. */
function drawObjective(ui: Ui, objective: NonNullable<SurvivalHud['objective']>, x: number, y: number, size: number, time: number): void {
  ui.fittedText(objective.label.toUpperCase(), x, y, {
    size,
    color: objective.incoming ? PALETTE.bloodBright : '#e0b35a',
    align: 'center',
    baseline: 'middle',
    bold: true,
    letterSpacing: 1,
    outline: true,
    alpha: objective.incoming ? 0.55 + 0.45 * Math.sin(time * 12) : 1,
    maxWidth: Math.min(ui.width - 32, 320),
  });
}

/**
 * Below this width, the four independent top corners start to overlap: the health
 * cluster's fixed 300px runs to about x=324, the resource column starts around
 * x=width-136, and the room name centred between them needs real room of its own —
 * squeezed enough that even a shrunk title starts to look cramped rather than merely
 * compact. A phone in portrait is comfortably under this, a tablet comfortably over.
 */
const COMPACT_WIDTH = 680;

/**
 * In-game overlay.
 *
 * Layout principle: the four corners carry state you glance at (health, progress,
 * resources, build), and the centre stays clear so nothing hides the fight. Below
 * `COMPACT_WIDTH` there is no room for four independent corners, so the top cluster
 * collapses into a single centred stack instead — same information, read top to
 * bottom rather than glanced at in four places.
 */
export function drawHud(ui: Ui, state: HudState): void {
  const { monster } = state;

  drawHurtVignette(ui, state.hurtFlash);

  if (ui.width < COMPACT_WIDTH) {
    drawCompactCluster(ui, state);
  } else {
    drawHealthCluster(ui, state);
    drawExperience(ui, state);
    drawProgress(ui, state);
    drawResources(ui, state);
  }

  drawDash(ui, monster, state.touchActive);
  if (!state.touchActive) drawRage(ui, monster, state.rageKey ?? 'Q');
  // Bottom centre is one stack: the boss bar on the floor, the temporary forms above
  // it. They used to share a band, and a boss fight is exactly when both are up.
  const lane = bottomLane(ui.width, state.touchActive);
  if (state.bossName) drawBossBar(ui, state, lane);
  const boonsTop = drawBoons(ui, state, lane, ui.height - lane.lift - (state.bossName ? BOSS_BAR_TOP + 4 : 52));
  drawBuild(ui, state);
  if (state.coach) drawCoach(ui, state.coach, state.touchActive, Math.min(ui.height - 134, boonsTop - 8));
}

/**
 * Health, experience, room progress and the run's headline numbers, stacked as one
 * centred column instead of four corners.
 *
 * The four numbers on the right (kills, time, damage, DPS) are condensed to one line
 * rather than dropped — they are the reason the results screen at the end of a run is
 * worth reading, so the mid-run version should not go dark just because the screen is
 * narrow.
 */
function drawCompactCluster(ui: Ui, state: HudState): void {
  const { monster, tracker } = state;
  const margin = 14;
  const w = ui.width - margin * 2;
  let y = 12;

  // Health.
  const hpRect = rect(margin, y, w, 18);
  ui.bar(hpRect, monster.healthFraction, {
    color: monster.healthFraction < 0.3 ? PALETTE.bloodBright : PALETTE.blood,
  });
  ui.text(`${Math.ceil(monster.hp)} / ${Math.round(monster.maxHp)}`, ui.width / 2, y + 9, {
    size: 12,
    color: PALETTE.ink,
    align: 'center',
    baseline: 'middle',
    bold: true,
    outline: true,
  });
  if (monster.shield > 0) {
    const fraction = clamp(monster.shield / monster.maxHp, 0, 1);
    ui.ctx.save();
    ui.roundRect(hpRect, 3);
    ui.ctx.clip();
    ui.ctx.fillStyle = 'rgba(140,190,255,0.55)';
    ui.ctx.fillRect(margin, y, w * fraction, 18);
    ui.ctx.restore();
  }
  y += 22;

  // Status effects — small, and skipped entirely rather than wrapped to a second
  // row if there isn't room; the health bar above already carries the urgency.
  if (monster.statuses.size > 0) {
    let sx = margin;
    for (const status of monster.statuses.list()) {
      if (sx + 18 > ui.width - margin) break;
      const def = STATUS_DEFS[status.id];
      ui.ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ui.ctx.fillRect(sx, y, 18, 18);
      ui.ctx.strokeStyle = def.color;
      ui.ctx.lineWidth = 1.2;
      ui.ctx.strokeRect(sx + 0.5, y + 0.5, 17, 17);
      ui.text(def.name.slice(0, 1), sx + 9, y + 9, {
        size: 11,
        color: def.color,
        align: 'center',
        baseline: 'middle',
        bold: true,
        outline: true,
      });
      if (status.stacks > 1) {
        ui.text(`${status.stacks}`, sx + 17, y + 17, {
          size: 9,
          color: PALETTE.ink,
          align: 'right',
          baseline: 'bottom',
          outline: true,
        });
      }
      sx += 22;
    }
    y += 24;
  }

  // Experience.
  ui.bar(rect(margin, y, w, 6), monster.xpFraction, {
    color: '#7fb2ff',
    background: 'rgba(0,0,0,0.55)',
    radius: 2,
  });
  if (monster.pendingLevels > 0) {
    drawPendingLevelGlow(ui.ctx, margin + w - 6, y - 4, state.elapsed);
  }
  y += 16;

  // Level (left) and souls (right) share the row the desktop layout gives each its
  // own corner for.
  ui.text(t('hud.levelAbbrev', { n: monster.level }), margin, y, {
    size: 11,
    color: PALETTE.muted,
    baseline: 'middle',
    bold: true,
    outline: true,
  });
  ui.swatch(ui.width / 2 + 4, y, '#9fd7ff', 4);
  ui.text(`${Math.floor(monster.souls)}`, ui.width - margin, y, {
    size: 13,
    color: '#cfeaff',
    align: 'right',
    baseline: 'middle',
    bold: true,
    outline: true,
  });
  y += 18;

  // Room name and progress.
  ui.fittedText(state.roomName.toUpperCase(), ui.width / 2, y, {
    size: 14,
    color: PALETTE.ink,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 2,
    outline: true,
    maxWidth: w,
  });
  y += 16;

  if (state.survival) {
    const { wave, warning, elite } = state.survival;
    ui.text(waveCounterLabel(wave, warning, elite), ui.width / 2, y, {
      size: 10,
      align: 'center',
      baseline: 'middle',
      letterSpacing: 1,
      ...waveCounterStyle(warning, elite, state.elapsed),
      outline: true,
    });
    y += 14;

    const survivalW = Math.min(200, w);
    ui.bar(rect(ui.width / 2 - survivalW / 2, y, survivalW, 5), survivalFraction(state.survival), { color: PALETTE.blood, radius: 2 });
    y += 16;

    ui.text(survivalClock(state.survival), ui.width / 2, y, {
      size: 11,
      color: PALETTE.muted,
      align: 'center',
      baseline: 'middle',
      outline: true,
    });
    y += 18;

    if (state.survival.objective) {
      drawObjective(ui, state.survival.objective, ui.width / 2, y, 12, state.elapsed);
      y += 18;
    }
  } else {
    ui.text(state.progressLabel ?? t('hud.roomProgress', { i: state.roomIndex + 1, n: state.totalRooms }), ui.width / 2, y, {
      size: 10,
      color: PALETTE.muted,
      align: 'center',
      baseline: 'middle',
      letterSpacing: 1,
      outline: true,
    });
    y += 14;

    const defenderW = Math.min(200, w);
    ui.bar(rect(ui.width / 2 - defenderW / 2, y, defenderW, 5),
      state.humansTotal > 0 ? state.humansAlive / state.humansTotal : 0,
      { color: '#8b2a30', radius: 2 },
    );
    y += 16;

    const label = state.cleared ? t('hud.cleared') : t('hud.remaining', { n: state.humansAlive });
    ui.text(label, ui.width / 2, y, {
      size: 11,
      color: state.cleared ? PALETTE.gold : PALETTE.muted,
      align: 'center',
      baseline: 'middle',
      bold: state.cleared,
      outline: true,
    });
    y += 18;
  }

  // Kills only: the one number a thumb-sized screen can show at a glance and that
  // answers "am I making progress". Time, damage and DPS are a bookkeeper's figures,
  // not something to read mid-fight — they live on the build sheet and the results.
  ui.fittedText(`${t('hud.killedShort')} ${tracker.totalKills}`, ui.width / 2, y, {
    size: 10,
    color: PALETTE.muted,
    align: 'center',
    baseline: 'middle',
    maxWidth: w,
    outline: true,
  });

  if (monster.isFrenzied) {
    ui.text(t('hud.frenzy'), ui.width / 2, y + 16, {
      size: 11,
      color: '#ffb347',
      align: 'center',
      bold: true,
      letterSpacing: 1,
      baseline: 'middle',
      outline: true,
    });
  }
}

// ---------------------------------------------------------------------------

/**
 * Red closing in from the edges as health drops.
 *
 * Measured off the whole screen rather than the safe area: this is the one HUD
 * element that is supposed to reach the physical edge of the glass, and one that
 * stopped short of the notch would put a hard red line across the display.
 */
function drawHurtVignette(ui: Ui, amount: number): void {
  if (amount <= 0.01) return;
  const ctx = ui.ctx;
  const { x, y, w, h } = ui.bleed;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const grad = ctx.createRadialGradient(
    cx,
    cy,
    Math.min(w, h) * 0.3,
    cx,
    cy,
    Math.max(w, h) * 0.7,
  );
  grad.addColorStop(0, 'rgba(160,20,26,0)');
  grad.addColorStop(1, `rgba(160,20,26,${(amount * 0.55).toFixed(3)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);
}

function drawHealthCluster(ui: Ui, state: HudState): void {
  const { monster } = state;
  const x = 24;
  const y = 24;
  const w = 300;

  // Health.
  const hpRect = rect(x, y, w, 20);
  ui.bar(hpRect, monster.healthFraction, {
    color: monster.healthFraction < 0.3 ? PALETTE.bloodBright : PALETTE.blood,
  });

  ui.text(
    `${Math.ceil(monster.hp)} / ${Math.round(monster.maxHp)}`,
    x + w / 2,
    y + 10,
    { size: 13, color: PALETTE.ink, align: 'center', baseline: 'middle', bold: true, outline: true },
  );

  // Shield rides on top of the health bar as a blue overlay.
  if (monster.shield > 0) {
    const fraction = clamp(monster.shield / monster.maxHp, 0, 1);
    ui.ctx.save();
    ui.roundRect(hpRect, 3);
    ui.ctx.clip();
    ui.ctx.fillStyle = 'rgba(140,190,255,0.55)';
    ui.ctx.fillRect(x, y, w * fraction, 20);
    ui.ctx.restore();
    ui.text(`+${Math.ceil(monster.shield)}`, x + w + 8, y + 10, {
      size: 12,
      color: '#a8caff',
      baseline: 'middle',
      bold: true,
      outline: true,
    });
  }

  // Status effects.
  let sx = x;
  const sy = y + 30;
  for (const status of monster.statuses.list()) {
    const def = STATUS_DEFS[status.id];
    ui.ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ui.ctx.fillRect(sx, sy, 22, 22);
    ui.ctx.strokeStyle = def.color;
    ui.ctx.lineWidth = 1.5;
    ui.ctx.strokeRect(sx + 0.5, sy + 0.5, 21, 21);

    ui.text(def.name.slice(0, 1), sx + 11, sy + 11, {
      size: 13,
      color: def.color,
      align: 'center',
      baseline: 'middle',
      bold: true,
      outline: true,
    });

    if (status.stacks > 1) {
      ui.text(`${status.stacks}`, sx + 20, sy + 21, {
        size: 10,
        color: PALETTE.ink,
        align: 'right',
        baseline: 'bottom',
        outline: true,
      });
    }
    sx += 26;
  }

  // Frenzy indicator.
  if (monster.isFrenzied) {
    ui.text(t('hud.frenzy'), x, sy + (monster.statuses.size > 0 ? 34 : 8), {
      size: 12,
      color: '#ffb347',
      bold: true,
      letterSpacing: 1.5,
      baseline: 'middle',
      outline: true,
    });
  }
}

/**
 * Level and experience.
 *
 * Sits directly under the health bar because the two are read together. A level-up
 * no longer interrupts the fight — it banks quietly, and a burning star pulses past
 * the bar's end until the player spends it at the portal.
 */
function drawExperience(ui: Ui, state: HudState): void {
  const { monster } = state;
  const x = 24;
  const y = 24 + 24 + (monster.statuses.size > 0 ? 30 : 0);
  const w = 300;

  ui.bar(rect(x, y, w, 9), monster.xpFraction, {
    color: '#7fb2ff',
    background: 'rgba(0,0,0,0.55)',
    radius: 2,
  });

  if (monster.pendingLevels > 0) {
    drawPendingLevelGlow(ui.ctx, x + w + 16, y + 4.5, state.elapsed);
  }

  ui.text(t('hud.levelAbbrev', { n: monster.level }), x, y + 20, {
    size: 12,
    color: PALETTE.muted,
    baseline: 'middle',
    bold: true,
    outline: true,
  });
  ui.text(
    `${Math.floor(monster.xpIntoLevel)} / ${monster.xpForNextLevel}`,
    x + w,
    y + 20,
    { size: 11, color: PALETTE.muted, align: 'right', baseline: 'middle', outline: true },
  );
}

/**
 * Pulsing "burning star" marking a banked, unclaimed level-up.
 *
 * Screen-space, not world-space — there is no HUD-anchored particle system to reuse
 * (see `run-screens.ts`'s reachable-node halo for the same hand-rolled idiom), so
 * this draws its own radial-gradient glow and star polygon straight to the canvas.
 */
function drawPendingLevelGlow(ctx: CanvasRenderingContext2D, x: number, y: number, time: number): void {
  const pulse = 1 + Math.sin(time * 5) * 0.15;
  const outerR = 8 * pulse;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.55 + Math.sin(time * 5) * 0.15;
  const halo = ctx.createRadialGradient(x, y, 0, x, y, outerR * 2.6);
  halo.addColorStop(0, 'rgba(255,226,138,0.9)');
  halo.addColorStop(1, 'rgba(255,123,49,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, outerR * 2.6, 0, TAU);
  ctx.fill();

  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  drawStarPath(ctx, x, y, outerR, outerR * 0.45, time * 2);
  ctx.fillStyle = '#ffe28a';
  ctx.fill();
  ctx.restore();
}

/** Five-point star path, points alternating outer/inner radius from `rotation`. */
function drawStarPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  rotation: number,
): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = rotation + (i * Math.PI) / 5;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/**
 * The Horde wave counter's text style — a plain muted label normally, pulsing for
 * the last `warningLeadSeconds` before a wave lands (see `Game.checkHordeProgress`):
 * red for an ordinary wave, gold and a touch more urgent for an elite one (see
 * `isEliteWave`). Waves can now arrive from any edge of the arena, so this pulse is
 * the player's only advance notice that one is about to.
 */
function waveCounterStyle(
  warning: boolean,
  elite: boolean,
  elapsedTime: number,
): { color: string; bold: boolean; alpha: number } {
  if (!warning) return { color: PALETTE.muted, bold: false, alpha: 1 };
  const speed = elite ? 20 : 14;
  return {
    color: elite ? PALETTE.gold : PALETTE.bloodBright,
    bold: true,
    alpha: 0.55 + 0.45 * Math.sin(elapsedTime * speed),
  };
}

/** "WAVE {n}" normally, "ELITE WAVE {n}" while warning of one — see `waveCounterStyle`. */
function waveCounterLabel(wave: number, warning: boolean, elite: boolean): string {
  return warning && elite ? t('horde.eliteWave', { n: wave }) : t('horde.wave', { n: wave });
}

function drawProgress(ui: Ui, state: HudState): void {
  const cx = ui.width / 2;

  // The health cluster ends around x=324 and the resource column starts around
  // x=width-136; a long arena name (a boss suffix appended to a settlement name, in a
  // wordier locale) can still reach past either at the narrow end of this layout's
  // range, so it shrinks to whatever room is actually free between them rather than
  // assuming a generous window.
  // The name is centred, so it gets twice the room on its tighter side.
  const centerRoom = Math.max(120, 2 * Math.min(cx - 334, ui.width - 146 - cx));
  ui.fittedText(state.roomName.toUpperCase(), cx, 26, {
    size: 15,
    color: PALETTE.ink,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 3,
    outline: true,
    maxWidth: centerRoom,
  });

  if (state.survival) {
    drawSurvivalProgress(ui, state.survival, cx, state.elapsed);
    return;
  }

  ui.text(state.progressLabel ?? t('hud.roomProgress', { i: state.roomIndex + 1, n: state.totalRooms }), cx, 46, {
    size: 11,
    color: PALETTE.muted,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 1.5,
    outline: true,
  });

  // Remaining defenders.
  const w = Math.min(240, centerRoom);
  const barRect = rect(cx - w / 2, 58, w, 6);
  const fraction = state.humansTotal > 0 ? state.humansAlive / state.humansTotal : 0;
  ui.bar(barRect, fraction, { color: '#8b2a30', radius: 2 });

  const label = state.cleared ? t('hud.cleared') : t('hud.remaining', { n: state.humansAlive });
  ui.text(label, cx, 76, {
    size: 12,
    color: state.cleared ? PALETTE.gold : PALETTE.muted,
    align: 'center',
    baseline: 'middle',
    bold: state.cleared,
    letterSpacing: state.cleared ? 1.5 : 0,
    outline: true,
  });
}

/** Same slot `drawProgress` uses for room-progress — a countdown and wave count instead. */
function drawSurvivalProgress(ui: Ui, survival: SurvivalHud, cx: number, elapsedTime: number): void {
  ui.text(waveCounterLabel(survival.wave, survival.warning, survival.elite), cx, 46, {
    size: 11,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 1.5,
    ...waveCounterStyle(survival.warning, survival.elite, elapsedTime),
    outline: true,
  });

  const w = 240;
  const barRect = rect(cx - w / 2, 58, w, 6);
  ui.bar(barRect, survivalFraction(survival), { color: PALETTE.blood, radius: 2 });

  ui.text(survivalClock(survival), cx, 76, {
    size: 12,
    color: PALETTE.muted,
    align: 'center',
    baseline: 'middle',
    outline: true,
  });

  if (survival.objective) drawObjective(ui, survival.objective, cx, 98, 14, elapsedTime);
}

function drawResources(ui: Ui, state: HudState): void {
  const x = ui.width - 24;
  const { tracker, monster } = state;

  // Souls.
  ui.swatch(x - 96, 26, '#9fd7ff', 5);
  ui.text(`${Math.floor(monster.souls)}`, x, 26, {
    size: 18,
    color: '#cfeaff',
    align: 'right',
    baseline: 'middle',
    bold: true,
    outline: true,
  });
  ui.text(t('hud.soulsLabel'), x - 86, 26, { size: 12, color: PALETTE.muted, baseline: 'middle', outline: true });

  const rows: Array<[string, string]> = [
    [t('hud.killedShort'), `${tracker.totalKills}`],
    [t('hud.timeShort'), formatTime(tracker.elapsed)],
    [t('hud.damageShort'), formatNumber(tracker.totalDamageDealt)],
    ['DPS', formatNumber(tracker.averageDps)],
  ];

  rows.forEach(([label, value], i) => {
    const y = 52 + i * 17;
    ui.text(label, x - 78, y, { size: 11, color: PALETTE.muted, baseline: 'middle', outline: true });
    ui.text(value, x, y, {
      size: 12,
      color: PALETTE.muted,
      align: 'right',
      baseline: 'middle',
      bold: true,
      outline: true,
    });
  });
}

/**
 * The Rage meter, above the dash pips — on a keyboard only: on glass the RAGE
 * button carries the same meter as its ring, right where the thumb looks for it.
 */
function drawRage(ui: Ui, monster: Monster, key: string): void {
  const x = 22;
  const y = ui.height - 66;
  const w = 118;
  const active = monster.rageActive > 0;
  const ready = monster.rageReady;
  const fill = active ? monster.rageActive / RAGE_TUNING.seconds : monster.rageMeter;
  const ctx = ui.ctx;

  ctx.save();
  ctx.fillStyle = 'rgba(20,16,18,0.8)';
  ctx.fillRect(x, y, w, 7);
  ctx.fillStyle = active ? '#ff5a3a' : ready ? `rgba(255,90,58,${0.7 + 0.3 * Math.sin(performance.now() / 120)})` : 'rgba(200,70,50,0.75)';
  ctx.fillRect(x, y, w * fill, 7);
  ctx.strokeStyle = ready ? '#ff8a6a' : 'rgba(150,110,100,0.45)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 6);
  ctx.restore();

  ui.text(ready ? t('hud.rageReady', { key }) : t('hud.rage'), x, y - 9, {
    size: 10,
    color: ready || active ? '#ff8a6a' : PALETTE.muted,
    baseline: 'middle',
    bold: ready,
    letterSpacing: 1,
    outline: true,
  });
}

function drawDash(ui: Ui, monster: Monster, touchActive: boolean): void {
  const y = ui.height - 34;
  const x = 28;
  const max = monster.stats.getInt('dashCharges');

  for (let i = 0; i < max; i++) {
    const cx = x + i * 26;
    const filled = i < monster.dashChargesAvailable;

    ui.ctx.save();
    ui.ctx.beginPath();
    ui.ctx.arc(cx, y, 9, 0, TAU);
    ui.ctx.fillStyle = filled ? 'rgba(190,120,255,0.75)' : 'rgba(40,36,46,0.8)';
    ui.ctx.fill();
    ui.ctx.strokeStyle = filled ? '#c9a0ff' : 'rgba(120,110,130,0.4)';
    ui.ctx.lineWidth = 1.4;
    ui.ctx.stroke();

    // The recharging pip fills clockwise.
    if (!filled && i === monster.dashChargesAvailable) {
      ui.ctx.beginPath();
      ui.ctx.moveTo(cx, y);
      ui.ctx.arc(cx, y, 9, -Math.PI / 2, -Math.PI / 2 + TAU * monster.dashCooldownFraction);
      ui.ctx.closePath();
      ui.ctx.fillStyle = 'rgba(150,100,210,0.45)';
      ui.ctx.fill();
    }
    ui.ctx.restore();
  }

  // The DASH button already carries its own label on touch; a key that doesn't
  // exist on the device has nothing to hint at.
  if (!touchActive) {
    ui.text(t('hint.dash'), x - 6, y + 22, { size: 11, color: PALETTE.muted, baseline: 'middle', outline: true });
  }
}

/**
 * Active temporary forms, bottom-centre.
 *
 * A boon changes how the monster plays as much as how it looks, so its remaining
 * time needs to be readable at a glance — the bar drains and the whole chip flashes
 * over the last three seconds.
 */
/**
 * The bottom-centre lane the boss bar and the temporary forms share.
 *
 * It keeps clear of the corners — the Rage meter and the build grid on a keyboard,
 * DASH and RAGE on glass (on either side, for the left-handed layout). Where the gap
 * between them is too narrow to read, the lane takes the full width and rises over
 * the corners instead: a phone in portrait has no room beside its buttons.
 */
export function bottomLane(width: number, touch: boolean): { width: number; lift: number } {
  const between = width - (touch ? 2 * 188 : 2 * 170);
  if (between >= 260) return { width: between, lift: 0 };
  return { width: width - 32, lift: touch ? 104 : 40 };
}

/** Returns the top of what it drew — `bottom` itself when there is nothing to draw. */
function drawBoons(ui: Ui, state: HudState, lane: { width: number }, bottom: number): number {
  const boons = state.monster.activeBoons;
  if (boons.length === 0) return bottom;

  const { chipW, chipH, gap, perRow } = boonLayout(lane.width, boons.length);
  const rows = Math.ceil(boons.length / perRow);

  boons.forEach((boon, i) => {
    // Rows stack upwards from `bottom`, each centred on its own.
    const row = Math.floor(i / perRow);
    const inRow = Math.min(perRow, boons.length - row * perRow);
    const x = (ui.width - (inRow * chipW + (inRow - 1) * gap)) / 2 + (i % perRow) * (chipW + gap);
    const y = bottom - chipH - (rows - 1 - row) * (chipH + gap);
    const fraction = clamp(boon.remaining / boon.total, 0, 1);
    const expiring = boon.remaining < 3;
    const flash = expiring ? 0.55 + 0.45 * Math.sin(state.elapsed * 12) : 1;

    ui.panel(rect(x, y, chipW, chipH), {
      fill: 'rgba(12,11,15,0.86)',
      border: boon.def.color,
      radius: 4,
      shadow: false,
    });

    // The name centres in what the seconds counter on the right leaves free.
    ui.fittedText(boon.def.name, x + 8 + (chipW - 32) / 2, y + 12, {
      size: 12,
      color: boon.def.color,
      align: 'center',
      baseline: 'middle',
      bold: true,
      alpha: flash,
      maxWidth: chipW - 32,
    });

    ui.bar(rect(x + 8, y + 22, chipW - 16, 5), fraction, {
      color: boon.def.color,
      background: 'rgba(0,0,0,0.6)',
      radius: 2,
      border: false,
    });

    ui.text(`${Math.ceil(boon.remaining)}`, x + chipW - 6, y + 12, {
      size: 11,
      color: expiring ? PALETTE.bad : PALETTE.muted,
      align: 'right',
      baseline: 'middle',
      alpha: flash,
    });
  });

  return bottom - rows * chipH - (rows - 1) * gap;
}

/**
 * Chips shrink as forms pile up, down to the narrowest that still reads; past that
 * they wrap onto another row instead of running off a phone's edge.
 */
export function boonLayout(room: number, count: number): { chipW: number; chipH: number; gap: number; perRow: number } {
  const gap = 8;
  const minW = 84;
  const perRow = Math.max(1, Math.min(count, Math.floor((room + gap) / (minW + gap))));
  const chipW = Math.max(minW, Math.min(150, (room - (perRow - 1) * gap) / perRow));
  return { chipW, chipH: 34, gap, perRow };
}

function drawBuild(ui: Ui, state: HudState): void {
  if (state.skills.length === 0) return;

  const right = ui.width - 24;
  const bottom = ui.height - 24;
  const perRow = 10;
  const size = 22;
  const gap = 4;

  const rows = Math.ceil(state.skills.length / perRow);

  state.skills.forEach((entry, i) => {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    const countInRow = Math.min(perRow, state.skills.length - row * perRow);
    const rowWidth = countInRow * size + (countInRow - 1) * gap;

    const x = right - rowWidth + col * (size + gap);
    const y = bottom - (rows - row) * (size + gap);

    const style = RARITY[entry.card.rarity];
    ui.ctx.fillStyle = 'rgba(12,11,15,0.85)';
    ui.ctx.fillRect(x, y, size, size);
    ui.ctx.strokeStyle = style.color;
    ui.ctx.lineWidth = 1.4;
    ui.ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);

    ui.text(entry.card.name.slice(0, 1), x + size / 2, y + size / 2, {
      size: 13,
      color: style.glow,
      align: 'center',
      baseline: 'middle',
      bold: true,
      outline: true,
    });

    if (entry.stacks > 1) {
      ui.text(`${entry.stacks}`, x + size - 2, y + size - 1, {
        size: 9,
        color: PALETTE.ink,
        align: 'right',
        baseline: 'bottom',
        outline: true,
      });
    }

    // Tooltip on hover.
    const zone = ui.hitZone(rect(x, y, size, size));
    if (zone.hovered) drawSkillTooltip(ui, entry.card, entry.stacks, x + size / 2, y - 8);
  });

  // The ≡ button already opens this on touch; TAB doesn't exist to hint at.
  if (!state.touchActive) {
    ui.text(t('hint.buildSheet'), right, bottom - rows * (size + gap) - 12, {
      size: 11,
      color: PALETTE.muted,
      align: 'right',
      baseline: 'middle',
      outline: true,
    });
  }
}

function drawSkillTooltip(
  ui: Ui,
  card: SkillCard,
  stacks: number,
  anchorX: number,
  anchorY: number,
): void {
  const width = 250;
  const padding = 12;
  const ctx = ui.ctx;

  ctx.save();
  ctx.font = `13px Georgia, serif`;
  const bodyHeight = estimateWrappedHeight(ctx, card.description, width - padding * 2, 13 * 1.4);
  ctx.restore();

  const height = 46 + bodyHeight;
  const x = clamp(anchorX - width / 2, 8, ui.width - width - 8);
  const y = anchorY - height;

  ui.panel(rect(x, y, width, height), { border: RARITY[card.rarity].color });

  ui.text(card.name, x + padding, y + 20, { size: 15, color: RARITY[card.rarity].glow, bold: true });
  ui.text(
    stacks > 1 ? `${RARITY[card.rarity].name} ×${stacks}` : RARITY[card.rarity].name,
    x + width - padding,
    y + 20,
    { size: 11, color: PALETTE.muted, align: 'right' },
  );
  ui.paragraph(card.description, x + padding, y + 42, width - padding * 2, {
    size: 13,
    color: PALETTE.muted,
  });
}

function estimateWrappedHeight(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  lineHeight: number,
): number {
  const words = text.split(' ');
  let lines = 1;
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines++;
      line = word;
    } else {
      line = candidate;
    }
  }
  return lines * lineHeight;
}

/** Height above the bottom edge of the top of the boss's name. */
const BOSS_BAR_TOP = 96;

function drawBossBar(ui: Ui, state: HudState, lane: { width: number; lift: number }): void {
  const w = Math.min(560, lane.width);
  const x = (ui.width - w) / 2;
  const y = ui.height - 74 - lane.lift;

  ui.fittedText(state.bossName!.toUpperCase(), ui.width / 2, y - 12, {
    size: 15,
    color: PALETTE.gold,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 4,
    outline: true,
    maxWidth: ui.width - 32,
  });

  ui.bar(rect(x, y, w, 14), state.bossHealth, {
    color: '#b5252d',
    background: 'rgba(0,0,0,0.7)',
  });
}

/** Colour for a damage type, exported for other screens. */
export function typeColor(type: keyof typeof DAMAGE_INFO): string {
  return DAMAGE_INFO[type].color;
}
