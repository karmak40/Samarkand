import { TAU } from '../core/math';
import { ASHES, ashLayout, type AshesState, towersFallen } from '../progression/ashes';
import type { Ui } from './widgets';

/**
 * The ash map, drawn faint behind the title screen: the world the monster is
 * burning, Samarkand at its heart. Lands not yet reached lie under fog; burned
 * villages are embers; the city loses a tower for every campaign won.
 */
export function drawAshMap(
  ui: Ui,
  ashes: AshesState,
  victories: number,
  deepestLand: number,
  time: number,
  cx: number,
  cy: number,
  radius: number,
): void {
  const ctx = ui.ctx;
  ctx.save();

  // The rim of the known world and the three borders between lands.
  ctx.globalAlpha = 0.16;
  ctx.strokeStyle = '#8a7a62';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 6]);
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, TAU);
  ctx.stroke();
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + Math.PI / 3 + (i * TAU) / 3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * radius * 0.26, cy + Math.sin(a) * radius * 0.26);
    ctx.lineTo(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  for (const v of ashLayout()) {
    const x = cx + v.x * radius;
    const y = cy + v.y * radius;
    const reached = v.land <= deepestLand;
    const burned = v.order < (ashes.burned[v.land - 1] ?? 0);
    if (burned) {
      // An ember that breathes, each on its own beat.
      const flicker = 0.55 + Math.sin(time * 2.2 + v.order * 1.7 + v.land) * 0.25;
      ctx.globalAlpha = 0.32 * flicker;
      ctx.fillStyle = '#ff6a2a';
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.75 * flicker;
      ctx.fillStyle = '#ffb347';
      ctx.beginPath();
      ctx.arc(x, y, 1.8, 0, TAU);
      ctx.fill();
    } else {
      // A standing village: a tiny roof, grey where known, nearly lost in fog where not.
      ctx.globalAlpha = reached ? 0.3 : 0.1;
      ctx.fillStyle = '#b9b2a2';
      ctx.beginPath();
      ctx.moveTo(x, y - 3);
      ctx.lineTo(x + 3, y + 1);
      ctx.lineTo(x - 3, y + 1);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Samarkand: a ring of walls and seven towers, the fallen ones broken and burning.
  const cityR = radius * 0.17;
  const fallen = towersFallen(victories);
  ctx.globalAlpha = 0.28;
  ctx.strokeStyle = '#d8a13a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, cityR, 0, TAU);
  ctx.stroke();
  for (let i = 0; i < ASHES.towers; i++) {
    const a = -Math.PI / 2 + (i * TAU) / ASHES.towers;
    const x = cx + Math.cos(a) * cityR;
    const y = cy + Math.sin(a) * cityR;
    if (i < fallen) {
      const flicker = 0.6 + Math.sin(time * 3 + i) * 0.3;
      ctx.globalAlpha = 0.5 * flicker;
      ctx.fillStyle = '#ff6a2a';
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, TAU);
      ctx.fill();
    } else {
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = '#d8a13a';
      ctx.fillRect(x - 3, y - 6, 6, 9);
      ctx.fillRect(x - 4, y - 8, 2, 2);
      ctx.fillRect(x + 2, y - 8, 2, 2);
    }
  }
  // The palace at the heart, the thing all of it leads to.
  ctx.globalAlpha = fallen >= ASHES.towers ? 0.55 + Math.sin(time * 2) * 0.2 : 0.35;
  ctx.fillStyle = fallen >= ASHES.towers ? '#ff6a2a' : '#d8a13a';
  ctx.beginPath();
  ctx.arc(cx, cy - 2, 5, Math.PI, 0);
  ctx.fill();
  ctx.fillRect(cx - 5, cy - 2, 10, 6);

  ctx.restore();
}
