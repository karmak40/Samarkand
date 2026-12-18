import { t } from '../i18n';
import { parseSeedLabel } from '../progression/daily';

/**
 * "Play a friend's seed": a small native form over the canvas.
 *
 * The rest of the UI is drawn on the canvas, but typing is the one thing a canvas
 * cannot do well — a real `<input>` brings the phone's own keyboard, paste, and
 * autocorrect turned off. Resolves with the seed, or null when dismissed.
 */
export function openSeedEntry(): Promise<number | null> {
  return new Promise((resolve) => {
    const scrim = document.createElement('div');
    scrim.style.cssText =
      'position:fixed;inset:0;z-index:50;display:flex;align-items:center;justify-content:center;' +
      'background:rgba(0,0,0,0.72);font-family:Georgia,serif;';

    const box = document.createElement('form');
    box.style.cssText =
      'width:min(340px,88vw);padding:20px;border:1px solid rgba(216,161,58,0.55);border-radius:10px;' +
      'background:#141217;color:#e8e2d4;display:flex;flex-direction:column;gap:12px;box-sizing:border-box;';

    const title = document.createElement('div');
    title.textContent = t('challenge.enterTitle');
    title.style.cssText = 'font-size:19px;color:#d8a13a;text-align:center;';

    const hint = document.createElement('div');
    hint.textContent = t('challenge.enterHint');
    hint.style.cssText = 'font-size:13px;color:#b9b2a2;text-align:center;line-height:1.35;';

    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.maxLength = 16;
    input.placeholder = '1FX6JGG';
    input.setAttribute('autocapitalize', 'characters');
    input.style.cssText =
      'font:22px Georgia,serif;letter-spacing:4px;text-align:center;text-transform:uppercase;padding:10px;' +
      'border-radius:6px;border:1px solid #5a5248;background:#0b0a0c;color:#9fd7ff;outline:none;';

    const error = document.createElement('div');
    error.style.cssText = 'font-size:12px;color:#e0464e;text-align:center;min-height:14px;';

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:10px;';
    const button = (label: string, primary: boolean): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = primary ? 'submit' : 'button';
      b.textContent = label;
      b.style.cssText =
        'flex:1;padding:11px 0;border-radius:6px;font:bold 15px Georgia,serif;cursor:pointer;' +
        (primary
          ? 'background:#3a1416;color:#f2ead8;border:1px solid #b3262e;'
          : 'background:#1c1a1f;color:#b9b2a2;border:1px solid #4a443d;');
      return b;
    };
    const cancel = button(t('challenge.cancel'), false);
    const play = button(t('challenge.play'), true);
    row.append(cancel, play);

    box.append(title, hint, input, error, row);
    scrim.append(box);
    document.body.append(scrim);
    // The canvas listens on window for keys; typing here must not steer the monster.
    const stopKeys = (e: KeyboardEvent): void => {
      e.stopPropagation();
      if (e.key === 'Escape') close(null);
    };
    scrim.addEventListener('keydown', stopKeys);
    scrim.addEventListener('keyup', (e) => e.stopPropagation());
    setTimeout(() => input.focus(), 30);

    let done = false;
    const close = (value: number | null): void => {
      if (done) return;
      done = true;
      scrim.remove();
      resolve(value);
    };
    cancel.addEventListener('click', () => close(null));
    scrim.addEventListener('mousedown', (e) => {
      if (e.target === scrim) close(null);
    });
    box.addEventListener('submit', (e) => {
      e.preventDefault();
      const seed = parseSeedLabel(input.value);
      if (seed === null) {
        error.textContent = t('challenge.badSeed');
        input.focus();
        return;
      }
      close(seed);
    });
  });
}
