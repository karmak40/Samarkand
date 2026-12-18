import { t } from '../i18n';
import type { RunEvent } from '../progression/events';
import { PALETTE, rect, type Ui } from './widgets';

/** Where an event stands: the question, or the answer's consequence. */
export interface EventView {
  event: RunEvent;
  /** Null while choosing; the outcome's text key once chosen. */
  outcomeKey: string | null;
  /** Souls the monster carries, to grey out what it cannot pay for. */
  souls: number;
}

export type EventAction = { kind: 'none' } | { kind: 'choose'; index: number } | { kind: 'continue' };

/**
 * An event between fights: a title, a short scene, and its answers as buttons —
 * each with a one-line hint of what it costs and risks. Once answered, the scene's
 * consequence replaces the answers and a single "on" button leaves.
 */
export function drawEvent(ui: Ui, view: EventView): EventAction {
  ui.scrim(0.93);
  const id = view.event.id;
  const w = Math.min(ui.width - 32, 520);
  const x = ui.width / 2 - w / 2;
  let y = Math.max(40, ui.height * 0.14);

  ui.fittedText(t(`event.${id}.title`).toUpperCase(), ui.width / 2, y, {
    size: 24,
    color: '#d8a13a',
    align: 'center',
    baseline: 'middle',
    letterSpacing: 5,
    maxWidth: ui.width - 40,
  });
  y += 34;

  if (view.outcomeKey === null) {
    y += ui.paragraph(t(`event.${id}.story`), x, y, w, { size: 15, color: PALETTE.ink, lineHeight: 22 });
    y += 26;
    let action: EventAction = { kind: 'none' };
    view.event.choices.forEach((choice, index) => {
      const cost = choice.costSouls ?? 0;
      const affordable = view.souls >= cost;
      const label = t(`event.${id}.${choice.id}`);
      const hint = t(`event.${id}.${choice.id}.hint`);
      if (
        ui.button(rect(x, y, w, 58), cost > 0 ? `${label} (${t('unit.souls', { n: cost })})` : label, {
          accent: index === 0 ? PALETTE.blood : '#9fd7ff',
          size: 16,
          sub: hint,
          disabled: !affordable,
        })
      ) {
        action = { kind: 'choose', index };
      }
      y += 68;
    });
    return action;
  }

  y += ui.paragraph(t(view.outcomeKey), x, y, w, { size: 15, color: PALETTE.ink, lineHeight: 22, italic: true });
  y += 30;
  if (ui.button(rect(ui.width / 2 - 110, y, 220, 48), t('event.continue'), { accent: PALETTE.gold, size: 16 })) {
    return { kind: 'continue' };
  }
  return { kind: 'none' };
}
