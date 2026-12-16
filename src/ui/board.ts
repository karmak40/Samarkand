import type { Input } from '../core/input';
import { clamp } from '../core/math';
import { t } from '../i18n';
import type { BoardMode, BoardResponse } from '../progression/board';
import { formatTime, PALETTE, rect, type Ui } from './widgets';

/** What the leaderboard screen is showing. */
export interface BoardView {
  status: 'loading' | 'ready' | 'error';
  data: BoardResponse | null;
  scroll: number;
}

export function newBoardView(): BoardView {
  return { status: 'loading', data: null, scroll: 0 };
}

/**
 * The daily hunt's board: today's best runs from everyone who chose to submit
 * theirs, with the player's own row picked out and their rank under the title.
 * The endless Horde's weekly board is the same screen with its own title and rows.
 */
export function drawBoard(ui: Ui, input: Input, view: BoardView, day: string, mode: BoardMode = 'daily'): 'none' | 'back' {
  const horde = mode === 'horde';
  ui.scrim(0.94);
  ui.fittedText(horde ? t('board.hordeTitle') : t('board.title'), ui.width / 2, 50, {
    size: 28,
    color: horde ? PALETTE.bloodBright : '#8fd6a8',
    align: 'center',
    baseline: 'middle',
    letterSpacing: 8,
    maxWidth: ui.width - 48,
  });

  const data = view.data;
  const sub =
    view.status === 'loading'
      ? t('board.loading')
      : view.status === 'error' || !data
        ? t('board.error')
        : data.rank !== null
          ? t(horde ? 'board.hordeRank' : 'board.rank', { rank: data.rank, total: data.total, day })
          : t(horde ? 'board.hordeCount' : 'board.count', { total: data.total, day });
  ui.fittedText(sub, ui.width / 2, 82, {
    size: 13,
    color: PALETTE.muted,
    align: 'center',
    baseline: 'middle',
    italic: true,
    maxWidth: ui.width - 48,
  });

  const w = Math.min(560, ui.width - 24);
  const x = (ui.width - w) / 2;
  const top = 108;
  const bottom = ui.height - 70;
  const rowH = 30;

  if (view.status === 'ready' && data) {
    if (data.entries.length === 0) {
      ui.fittedText(t('board.empty'), ui.width / 2, top + 40, {
        size: 14,
        color: PALETTE.dim,
        align: 'center',
        baseline: 'middle',
        maxWidth: w,
      });
    }

    const visible = Math.max(1, Math.floor((bottom - top) / rowH));
    const maxScroll = Math.max(0, data.entries.length - visible);
    if (input.wheel !== 0) view.scroll += input.wheel > 0 ? 3 : -3;
    view.scroll = clamp(view.scroll, 0, maxScroll);

    const narrow = w < 420;
    data.entries.slice(view.scroll, view.scroll + visible).forEach((e, i) => {
      const rank = view.scroll + i + 1;
      const y = top + i * rowH;
      if (e.you) {
        ui.ctx.fillStyle = 'rgba(143,214,168,0.12)';
        ui.ctx.fillRect(x, y, w, rowH - 2);
      }
      const color = e.you ? '#cff5dc' : rank <= 3 ? PALETTE.gold : PALETTE.ink;
      ui.text(`${rank}`, x + 28, y + rowH / 2, { size: 13, color, align: 'right', baseline: 'middle', bold: rank <= 3 });
      ui.fittedText(e.name, x + 40, y + rowH / 2, {
        size: 13,
        color,
        baseline: 'middle',
        maxWidth: narrow ? w * 0.42 : w * 0.4,
        minScale: 0.7,
      });
      const stats = horde
        ? t('board.rowHorde', { time: formatTime(e.seconds), wave: e.wave ?? 0, kills: e.kills })
        : e.victory
          ? t('board.rowVictory', { kills: e.kills, time: formatTime(e.seconds) })
          : t('board.row', { rooms: e.rooms, kills: e.kills });
      ui.fittedText(stats, x + w - 10, y + rowH / 2, {
        size: 12,
        color: e.victory && !horde ? PALETTE.gold : PALETTE.muted,
        align: 'right',
        baseline: 'middle',
        maxWidth: narrow ? w * 0.46 : w * 0.5,
        minScale: 0.7,
      });
    });
  }

  if (
    ui.button(rect(ui.width / 2 - 90, ui.height - 52, 180, 34), t('common.back'), { accent: PALETTE.muted, size: 13 }) ||
    input.consumePress('pause')
  ) {
    return 'back';
  }
  return 'none';
}
