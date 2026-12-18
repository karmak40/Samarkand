import { t } from '../i18n';

/**
 * Voices: the people of a settlement shout as it dies — "Monster!", "Run!", "To
 * arms!" — a line over a head at the moments that matter, so a fight reads as a
 * village going under rather than sprites losing health.
 *
 * Purely on screen. It never touches the world's random stream: a room plays out
 * the same with or without its voices, which the replay tests rely on. Variants
 * are taken in turn from a counter instead, and one shared cooldown keeps a crowd
 * of forty from all shouting in the same frame.
 */
export type BarkKind = 'spot' | 'arms' | 'witness' | 'rout' | 'messenger' | 'possessed' | 'charge';

/** Lines per kind, as `bark.<kind>.<i>` in the dictionaries. */
export const BARK_VARIANTS: Readonly<Record<BarkKind, number>> = {
  spot: 4,
  arms: 4,
  witness: 4,
  rout: 3,
  messenger: 3,
  possessed: 3,
  charge: 3,
};

/** Some moments always deserve a voice; the rest wait their turn. */
const ALWAYS: ReadonlySet<BarkKind> = new Set(['messenger', 'possessed']);

export const BARK_TUNING = {
  /** Seconds between any two lines. */
  cooldown: 1.15,
  /** Further than this from the monster, nobody hears it — and nobody sees it. */
  range: 520,
} as const;

interface Speaker {
  x: number;
  y: number;
  radius: number;
}

interface TextSink {
  add(x: number, y: number, text: string, color: string, size?: number, emphasis?: number): void;
}

export class Barks {
  private cooldown = 0;
  private counter = 0;
  enabled = true;

  update(dt: number): void {
    if (this.cooldown > 0) this.cooldown -= dt;
  }

  reset(): void {
    this.cooldown = 0;
  }

  /**
   * Shout a line over `who`, if the moment is free, the monster is near and — given
   * the view — the line would be on screen: one shouted past the edge would spend
   * the shared cooldown on nothing.
   */
  say(
    who: Speaker,
    kind: BarkKind,
    texts: TextSink,
    monster: { x: number; y: number },
    view?: { x: number; y: number; w: number; h: number },
  ): boolean {
    if (!this.enabled) return false;
    const always = ALWAYS.has(kind);
    if (!always && this.cooldown > 0) return false;
    if (Math.hypot(who.x - monster.x, who.y - monster.y) > BARK_TUNING.range) return false;
    if (view && (who.x < view.x || who.x > view.x + view.w || who.y < view.y || who.y > view.y + view.h)) return false;
    this.cooldown = BARK_TUNING.cooldown;
    const variant = this.counter++ % BARK_VARIANTS[kind];
    const color = kind === 'possessed' ? '#d4a8ff' : kind === 'messenger' ? '#ff9a8a' : '#efe6d2';
    texts.add(who.x, who.y - who.radius - 22, t(`bark.${kind}.${variant}`), color, 13, 0.25);
    return true;
  }
}
