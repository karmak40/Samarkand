import { t } from '../i18n';
import { PALETTE, rect, type Ui } from './widgets';

export type TributeAction = 'none' | 'take' | 'double';

/** Where the ×2 offer stands: not offered, offered, or its ad is playing. */
export type TributeAdState = 'none' | 'offer' | 'watching';

/**
 * "Your cult gathered N souls while you were away" — over the title screen, the
 * first thing a returning player sees (see `progression/tribute.ts`).
 *
 * Taking it is the big button; doubling it for an ad is the second, and only there
 * when an ad can actually play.
 */
export function drawTributeOffer(ui: Ui, amount: number, ad: TributeAdState): TributeAction {
  ui.scrim(0.8);

  const w = Math.min(420, ui.width - 32);
  const x = (ui.width - w) / 2;
  const pad = 22;
  const textW = w - pad * 2;
  const bodyH = ui.paragraph(t('tribute.body'), -100_000, -100_000, textW, { size: 14 });
  const buttons = ad === 'none' ? 1 : 2;
  const h = pad + 30 + 52 + bodyH + 20 + buttons * 52 + pad;
  const y = Math.max(12, (ui.height - h) / 2);

  ui.panel(rect(x, y, w, h), { fill: 'rgba(16,15,19,0.97)', border: 'rgba(159,215,255,0.45)', radius: 10 });

  let cursor = y + pad;
  ui.fittedText(t('tribute.title'), ui.width / 2, cursor + 12, {
    size: 18,
    color: PALETTE.gold,
    align: 'center',
    baseline: 'middle',
    maxWidth: textW,
  });
  cursor += 30;
  ui.text(`+${amount}`, ui.width / 2, cursor + 22, {
    size: 40,
    color: '#9fd7ff',
    align: 'center',
    baseline: 'middle',
    bold: true,
  });
  cursor += 52;
  cursor += ui.paragraph(t('tribute.body'), x + pad, cursor, textW, { size: 14, color: PALETTE.ink, baseline: 'top' });
  cursor += 20;

  let action: TributeAction = 'none';
  if (ui.button(rect(x + pad, cursor, textW, 44), t('tribute.take', { n: amount }), { accent: PALETTE.gold, size: 16 })) {
    action = 'take';
  }
  cursor += 52;
  if (ad !== 'none') {
    const label = ad === 'watching' ? t('cardDraft.adRerollWatching') : t('tribute.double', { n: amount * 2 });
    if (ui.button(rect(x + pad, cursor, textW, 44), label, { accent: PALETTE.ink, size: 14, disabled: ad === 'watching' })) {
      action = 'double';
    }
  }
  return action;
}
