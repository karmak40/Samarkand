import { t } from '../i18n';
import type { MonsterBody } from '../progression/evolution';
import { drawBodyPortrait } from '../render/monster-render';
import { formatTime } from './widgets';

/** What a run's postcard shows. */
export interface PostcardData {
  body: MonsterBody;
  kills: number;
  rooms: number;
  seconds: number;
  souls: number;
  /** "seed 1D02ODI" or "daily seed …" — the challenge someone else can take up. */
  seedLine: string;
  /** How it ended: "THE ASHES" / "THE LAND IS BURNED". */
  verdict: string;
  /** The name the run earned: "the Village-Eater". */
  epithet: string;
}

const W = 1080;
const H = 1350;

/**
 * "The ashes": a picture of the run to send to someone.
 *
 * A free game lives on being passed around, and a screenshot of a results table is
 * not something anyone forwards. This is: the creature as it ended the run, one huge
 * number, and the seed — so the person who receives it can play the very same run
 * and try to beat it. 4:5, the shape every feed and messenger shows uncropped.
 */
export function renderPostcard(data: PostcardData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Embers over a dark burn.
  const bg = ctx.createRadialGradient(W / 2, H * 0.42, 60, W / 2, H * 0.5, H * 0.75);
  bg.addColorStop(0, '#3a1416');
  bg.addColorStop(0.55, '#140a0c');
  bg.addColorStop(1, '#060506');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  let seed = (data.kills * 7919 + data.rooms * 104729 + Math.floor(data.seconds)) >>> 0;
  const rand = (): number => {
    seed = (Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
    return seed / 0xffffffff;
  };
  for (let i = 0; i < 140; i++) {
    ctx.globalAlpha = 0.15 + rand() * 0.6;
    ctx.fillStyle = rand() < 0.6 ? '#ff8a3c' : '#ffd27a';
    const r = 1 + rand() * 3;
    ctx.beginPath();
    ctx.arc(rand() * W, rand() * H, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const centre = (text: string, y: number, size: number, color: string, weight = 'bold', spacing = 0): void => {
    ctx.font = `${weight} ${size}px Georgia, serif`;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if ('letterSpacing' in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = `${spacing}px`;
    ctx.fillText(text, W / 2, y, W - 120);
  };

  centre('S A M A R K A N D', 110, 64, '#b3262e', 'normal', 6);
  centre(data.verdict, 182, 40, '#e8e2d4', 'bold', 3);
  centre(data.epithet, 236, 34, '#d8a13a', 'italic');

  // Limbs and tails reach about three core radii past the body: sized so the tail
  // ends above the number.
  drawBodyPortrait(ctx, data.body, W / 2, 450, 230, 0.4);

  centre(`${data.kills}`, 860, 190, '#f2ead8');
  centre(t('resultStat.killedHumans').toUpperCase(), 970, 40, '#d8a13a', 'normal', 4);

  const line = `${t('resultStat.roomsCleared')}: ${data.rooms}   ·   ${t('resultStat.time')}: ${formatTime(data.seconds)}   ·   ${t('resultStat.soulsCollected')}: ${data.souls}`;
  centre(line, 1045, 30, '#b9b2a2', 'normal');

  ctx.strokeStyle = 'rgba(216,161,58,0.5)';
  ctx.lineWidth = 2;
  ctx.strokeRect(140, 1100, W - 280, 150);
  centre(t('postcard.challenge'), 1145, 38, '#e8e2d4');
  centre(data.seedLine, 1205, 32, '#9fd7ff', 'normal');

  return canvas;
}

/**
 * Hand the postcard to the system share sheet where there is one (phones, most
 * browsers on a phone), and download it otherwise.
 */
export async function sharePostcard(canvas: HTMLCanvasElement, text: string): Promise<'shared' | 'saved' | 'failed'> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return 'failed';
  const file = new File([blob], 'samarkand.png', { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], text });
      return 'shared';
    } catch {
      // Dismissing the sheet throws too; that is not a failure worth a fallback.
      return 'failed';
    }
  }
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'samarkand.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return 'saved';
  } catch {
    return 'failed';
  }
}
