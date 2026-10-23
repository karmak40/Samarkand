import type { Input } from '../core/input';
import { clamp } from '../core/math';
import { t } from '../i18n';
import {
  ascensionEffects,
  ascensionRungDescription,
  ascensionRungName,
  MAX_ASCENSION,
} from '../progression/ascension';
import { type MetaProgress } from '../progression/meta';
import { PALETTE, rect, type Ui } from './widgets';

/**
 * The ascension ladder: rung 0 (the plain campaign) to `MAX_ASCENSION`, one row
 * each, picked by clicking.
 *
 * Every rung shows the one rule it adds, because rung N is all of 1..N at once and
 * the player has to be able to read the whole stack before choosing it. Locked
 * rungs are listed too — the same "knowing what is out there is the pull" reason
 * the Lair and the Horde ladder show what is still closed.
 *
 * Returns true when the player backs out.
 */
export function drawAscensionMenu(ui: Ui, input: Input, meta: MetaProgress, state: { scroll: number }): boolean {
  ui.scrim(0.94);

  ui.fittedText(t('ascension.title'), ui.width / 2, 50, {
    size: 30,
    color: PALETTE.gold,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 10,
    maxWidth: ui.width - 48,
  });
  ui.fittedText(t('ascension.subtitle'), ui.width / 2, 82, {
    size: 14,
    color: PALETTE.muted,
    align: 'center',
    baseline: 'middle',
    italic: true,
    maxWidth: ui.width - 48,
  });

  const selected = ascensionEffects(meta.selectedAscension);
  ui.fittedText(
    t('ascension.current', {
      level: selected.level,
      bonus: Math.round((selected.soulReward - 1) * 100),
    }),
    ui.width / 2,
    112,
    { size: 14, color: '#cfeaff', align: 'center', baseline: 'middle', bold: true, maxWidth: ui.width - 48 },
  );

  // --- rung list ----------------------------------------------------------------
  const rungs = MAX_ASCENSION + 1;
  const listW = Math.min(600, ui.width - 48);
  const listX = ui.width / 2 - listW / 2;
  const rowH = 62;
  const gap = 8;
  const top = 140;
  const bottom = ui.height - 64;
  const visibleRows = Math.max(1, Math.floor((bottom - top) / (rowH + gap)));
  const maxScroll = Math.max(0, rungs - visibleRows);

  if (input.wheel !== 0) state.scroll += input.wheel > 0 ? 1 : -1;
  state.scroll = clamp(state.scroll, 0, maxScroll);

  const first = state.scroll;
  const last = Math.min(rungs, first + visibleRows);

  for (let level = first; level < last; level++) {
    const y = top + (level - first) * (rowH + gap);
    const bounds = rect(listX, y, listW, rowH);
    const open = level <= meta.ascensionAvailable;
    const isSelected = level === meta.selectedAscension;
    const cleared = level <= meta.ascensionCleared;
    const zone = open ? ui.hitZone(bounds) : { hovered: false, clicked: false };

    ui.panel(bounds, {
      fill: isSelected ? 'rgba(42,34,20,0.97)' : zone.hovered ? 'rgba(30,26,32,0.97)' : 'rgba(16,15,19,0.95)',
      border: isSelected ? PALETTE.gold : open ? (zone.hovered ? PALETTE.gold : 'rgba(216,161,58,0.45)') : 'rgba(110,104,92,0.3)',
      radius: 8,
    });

    const name = level === 0 ? t('ascension.none') : `${level}. ${ascensionRungName(level)}`;
    ui.text(name, bounds.x + 18, bounds.y + 22, {
      size: 16,
      color: open ? PALETTE.ink : PALETTE.dim,
      baseline: 'middle',
      bold: true,
      maxWidth: bounds.w * 0.6,
    });
    ui.text(level === 0 ? t('ascension.noneDesc') : ascensionRungDescription(level), bounds.x + 18, bounds.y + 44, {
      size: 12,
      color: open ? PALETTE.muted : PALETTE.dim,
      baseline: 'middle',
      maxWidth: bounds.w - 36,
    });

    // The right-hand tag: chosen, won, or what opens it.
    const tag = isSelected
      ? t('ascension.selected')
      : cleared
        ? t('ascension.cleared')
        : !open
          ? t('ascension.locked', { n: level - 1 })
          : '';
    if (tag) {
      ui.text(tag, bounds.x + bounds.w - 18, bounds.y + 22, {
        size: 11,
        color: isSelected ? PALETTE.gold : cleared ? PALETTE.good : PALETTE.dim,
        align: 'right',
        baseline: 'middle',
        letterSpacing: 1,
        maxWidth: bounds.w * 0.35,
      });
    }

    if (zone.clicked) meta.chooseAscension(level);
  }

  if (maxScroll > 0) {
    const trackH = bottom - top;
    const thumbH = Math.max(24, (trackH * visibleRows) / rungs);
    const thumbY = top + (trackH - thumbH) * (state.scroll / maxScroll);
    ui.ctx.fillStyle = 'rgba(148,138,118,0.18)';
    ui.ctx.fillRect(listX + listW + 12, top, 4, trackH);
    ui.ctx.fillStyle = 'rgba(216,161,58,0.6)';
    ui.ctx.fillRect(listX + listW + 12, thumbY, 4, thumbH);
  }

  return (
    ui.button(rect(ui.width / 2 - 90, ui.height - 50, 180, 38), t('common.back'), {
      accent: PALETTE.muted,
      size: 13,
    }) || input.consumePress('pause')
  );
}
