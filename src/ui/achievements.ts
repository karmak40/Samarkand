import type { Input } from '../core/input';
import { clamp } from '../core/math';
import { t } from '../i18n';
import {
  ACHIEVEMENTS,
  achievementDescription,
  achievementName,
  achievementProgress,
  type AchievementDef,
} from '../progression/achievements';
import { formatCountdown, secondsUntilNextDaily } from '../progression/daily';
import { type MetaProgress } from '../progression/meta';
import { getQuest } from '../progression/quests';
import { formatNumber, PALETTE, rect, type Ui } from './widgets';

/** Counts read as counts: "3 / 25", not "3.0 / 25". Only huge totals get abbreviated. */
function formatCount(value: number): string {
  return value >= 100_000 ? formatNumber(value) : `${Math.round(value)}`;
}

export type TrialsAction = 'none' | 'back';

/**
 * The trials screen.
 *
 * Locked trials show exactly what they ask for and what they pay — a hidden
 * achievement can't change how anyone plays, and changing how you play is the entire
 * point of the list. Lifetime trials also show how far along you are, because "kill
 * 5000 humans" is only motivating when you can see the number moving.
 */
export function drawAchievements(
  ui: Ui,
  input: Input,
  meta: MetaProgress,
  state: { scroll: number },
): TrialsAction {
  ui.scrim(0.94);

  ui.fittedText(t('trials.title'), ui.width / 2, 50, {
    size: 30,
    color: PALETTE.gold,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 10,
    maxWidth: ui.width - 48,
  });
  ui.fittedText(t('trials.subtitle'), ui.width / 2, 82, {
    size: 14,
    color: PALETTE.muted,
    align: 'center',
    baseline: 'middle',
    italic: true,
    maxWidth: ui.width - 48,
  });

  // The two halves of the header sit either side of the centre; on a phone they
  // close in, or the wide desktop gap would push both off the glass.
  const headerGap = ui.width < 560 ? 10 : 150;
  ui.text(
    t('trials.progress', { owned: meta.achievementCount, total: meta.achievementTotal }),
    ui.width / 2 - headerGap,
    114,
    { size: 15, color: PALETTE.ink, align: 'right', baseline: 'middle', bold: true },
  );
  ui.text(t('trials.earnedSouls', { n: formatCount(meta.achievementSouls) }), ui.width / 2 + headerGap, 114, {
    size: 13,
    color: '#cfeaff',
    align: 'left',
    baseline: 'middle',
  });

  // --- today's quests ---------------------------------------------------------
  const questsH = drawQuests(ui, meta, Math.min(ui.width - 32, 640), 134);

  // --- grid -----------------------------------------------------------------
  const ctx = meta.achievementContext(null);
  // One column on a phone: two 220px cells do not fit a 390px screen, and used to
  // run off both edges.
  const columns = ui.width < 560 ? 1 : 2;
  const cellW = columns === 1 ? Math.min(430, ui.width - 32) : Math.max(220, Math.min(430, (ui.width - 160) / columns - 16));
  // Roomy enough for a three-line description: German and Russian run long, and a
  // trial the player can't read is a trial they won't chase.
  const cellH = 84;
  const gap = 10;
  const gridW = columns * cellW + (columns - 1) * gap;
  const gridX = (ui.width - gridW) / 2;
  const gridTop = 148 + questsH;
  const gridBottom = ui.height - 84;
  const visibleRows = Math.max(1, Math.floor((gridBottom - gridTop) / (cellH + gap)));
  const totalRows = Math.ceil(ACHIEVEMENTS.length / columns);
  const maxScroll = Math.max(0, totalRows - visibleRows);

  if (input.wheel !== 0) state.scroll += input.wheel > 0 ? 1 : -1;
  state.scroll = clamp(state.scroll, 0, maxScroll);

  const firstIndex = state.scroll * columns;
  const lastIndex = Math.min(ACHIEVEMENTS.length, firstIndex + visibleRows * columns);

  for (let i = firstIndex; i < lastIndex; i++) {
    const def = ACHIEVEMENTS[i]!;
    const slot = i - firstIndex;
    const x = gridX + (slot % columns) * (cellW + gap);
    const y = gridTop + Math.floor(slot / columns) * (cellH + gap);

    drawTrialCell(ui, meta, def, ctx, rect(x, y, cellW, cellH));
  }

  if (maxScroll > 0) {
    const trackH = gridBottom - gridTop;
    const thumbH = Math.max(24, (trackH * visibleRows) / totalRows);
    const thumbY = gridTop + (trackH - thumbH) * (state.scroll / maxScroll);
    ui.ctx.fillStyle = 'rgba(148,138,118,0.18)';
    ui.ctx.fillRect(gridX + gridW + 12, gridTop, 4, trackH);
    ui.ctx.fillStyle = 'rgba(216,161,58,0.6)';
    ui.ctx.fillRect(gridX + gridW + 12, thumbY, 4, thumbH);
  }

  let action: TrialsAction = 'none';
  if (
    ui.button(rect(ui.width / 2 - 90, ui.height - 60, 180, 34), t('common.back'), {
      accent: PALETTE.muted,
      size: 13,
    }) ||
    input.consumePress('pause')
  ) {
    action = 'back';
  }

  return action;
}

/**
 * Today's three quests, above the trials: one row each with its progress bar, and
 * the time left until they are dealt again. Returns the height it took.
 */
function drawQuests(ui: Ui, meta: MetaProgress, w: number, top: number): number {
  const state = meta.todaysQuests();
  const x = (ui.width - w) / 2;
  const rowH = 30;
  const h = 34 + state.ids.length * rowH;
  ui.panel(rect(x, top, w, h), { fill: 'rgba(20,26,20,0.88)', border: 'rgba(143,214,168,0.35)', radius: 6, shadow: false });

  ui.text(t('quests.title'), x + 14, top + 17, { size: 12, color: '#8fd6a8', baseline: 'middle', bold: true, letterSpacing: 2 });
  ui.text(t('quests.renew', { time: formatCountdown(secondsUntilNextDaily()) }), x + w - 14, top + 17, {
    size: 11,
    color: PALETTE.dim,
    align: 'right',
    baseline: 'middle',
  });

  state.ids.forEach((id, i) => {
    const q = getQuest(id);
    if (!q) return;
    const y = top + 34 + i * rowH;
    const done = state.claimed[i] === true;
    const progress = Math.min(q.target, state.progress[i] ?? 0);
    const barW = Math.min(120, w * 0.22);
    const rewardW = 64;
    const labelW = w - 28 - barW - rewardW - 16;

    ui.fittedText(t(`quest.${q.measure}`, { n: q.target }), x + 14, y + 10, {
      size: 13,
      color: done ? PALETTE.dim : PALETTE.ink,
      baseline: 'middle',
      maxWidth: labelW,
      minScale: 0.7,
    });
    const barX = x + w - 14 - rewardW - 8 - barW;
    ui.ctx.fillStyle = 'rgba(40,46,40,0.9)';
    ui.ctx.fillRect(barX, y + 6, barW, 8);
    ui.ctx.fillStyle = done ? '#8fd6a8' : 'rgba(143,214,168,0.6)';
    ui.ctx.fillRect(barX, y + 6, barW * (progress / q.target), 8);
    ui.text(done ? '✓' : `${progress}/${q.target}`, barX + barW / 2, y + 22, {
      size: 9,
      color: done ? '#8fd6a8' : PALETTE.dim,
      align: 'center',
      baseline: 'middle',
    });
    ui.text(t('quests.reward', { n: q.reward }), x + w - 14, y + 10, {
      size: 12,
      color: done ? PALETTE.dim : '#cfeaff',
      align: 'right',
      baseline: 'middle',
      bold: !done,
    });
  });

  return h + 12;
}

/** One trial: what it asks, what it pays, and how close you are. */
function drawTrialCell(
  ui: Ui,
  meta: MetaProgress,
  def: AchievementDef,
  ctx: ReturnType<MetaProgress['achievementContext']>,
  bounds: ReturnType<typeof rect>,
): void {
  const earned = meta.hasAchievement(def.id);
  const accent = earned ? PALETTE.good : def.scope === 'run' ? '#c9a0ff' : '#9fd7ff';

  ui.panel(bounds, {
    fill: earned ? 'rgba(18,22,18,0.85)' : 'rgba(14,13,17,0.92)',
    border: earned ? 'rgba(127,224,138,0.45)' : 'rgba(148,138,118,0.28)',
    radius: 6,
    shadow: false,
  });

  ui.text(achievementName(def), bounds.x + 14, bounds.y + 22, {
    size: 15,
    color: earned ? PALETTE.ink : accent,
    baseline: 'middle',
    bold: true,
  });

  ui.paragraph(achievementDescription(def), bounds.x + 14, bounds.y + 44, bounds.w - 92, {
    size: 12,
    color: earned ? PALETTE.muted : 'rgba(139,133,120,0.85)',
    lineHeight: 16,
  });

  if (earned) {
    ui.text(t('trials.earned'), bounds.x + bounds.w - 14, bounds.y + 22, {
      size: 12,
      color: PALETTE.good,
      align: 'right',
      baseline: 'middle',
      letterSpacing: 1,
    });
  } else {
    ui.text(`+${def.reward}`, bounds.x + bounds.w - 14, bounds.y + 24, {
      size: 19,
      color: '#cfeaff',
      align: 'right',
      baseline: 'middle',
      bold: true,
    });
    ui.text(t('hud.soulsLabel'), bounds.x + bounds.w - 14, bounds.y + 44, {
      size: 10,
      color: PALETTE.dim,
      align: 'right',
      baseline: 'middle',
    });
  }

  // A bar only means something for something that accumulates; a run-scoped trial
  // is pass or fail on one run, and a half-filled bar would be a lie.
  if (!earned && def.scope === 'life') {
    const progress = achievementProgress(def, ctx);
    if (progress.total > 1) {
      const barRect = rect(bounds.x + 14, bounds.y + bounds.h - 18, bounds.w - 92, 6);
      ui.bar(barRect, progress.total > 0 ? progress.current / progress.total : 0, {
        color: accent,
        radius: 2,
        border: false,
      });
      ui.text(
        `${formatCount(progress.current)} / ${formatCount(progress.total)}`,
        barRect.x + barRect.w + 10,
        barRect.y + 3,
        { size: 11, color: PALETTE.dim, baseline: 'middle' },
      );
    }
  }
}
