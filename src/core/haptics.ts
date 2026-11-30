import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

/**
 * Vibration feedback for the moments a thumb on glass should feel.
 *
 * On a phone the screen shake is half the story: the hand holding the device can't
 * see its own hit land. A short buzz is the cheapest way to sell one, and the
 * cheapest way to ruin one is to buzz on everything — so this is reserved for a
 * handful of events, and rate-limited so a swarm of arrows reads as one hit rather
 * than a phone ringing.
 *
 * Native builds go through Capacitor Haptics (the Taptic Engine on iOS, which
 * `navigator.vibrate` can't reach). The web falls back to `navigator.vibrate`, which
 * is a no-op on desktops and on iOS Safari. Every call is fire-and-forget: a
 * failed buzz is never worth an exception in the frame.
 */
export type HapticKind =
  /** Dash — a tap, so the dodge registers without looking. */
  | 'light'
  /** The monster is hit. */
  | 'hurt'
  /** A synergy forms, a level is gained. */
  | 'success'
  /** A boss dies, or the monster does. */
  | 'heavy';

/** Shortest gap between two buzzes of the same kind, in milliseconds. */
const MIN_GAP_MS: Record<HapticKind, number> = { light: 60, hurt: 180, success: 300, heavy: 400 };
/** `navigator.vibrate` patterns for the web fallback. */
const WEB_PATTERN: Record<HapticKind, number | number[]> = { light: 10, hurt: 25, success: [15, 60, 25], heavy: 60 };

let enabled = true;
const lastAt: Record<HapticKind, number> = { light: -Infinity, hurt: -Infinity, success: -Infinity, heavy: -Infinity };

export function setHapticsEnabled(value: boolean): void {
  enabled = value;
}

/** Whether there is anything on this device to vibrate. */
export function hapticsSupported(): boolean {
  return Capacitor.isNativePlatform() || (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function');
}

export function haptic(kind: HapticKind, nowMs: number = performance.now()): void {
  if (!enabled) return;
  if (nowMs - lastAt[kind] < MIN_GAP_MS[kind]) return;
  lastAt[kind] = nowMs;

  try {
    if (Capacitor.isNativePlatform()) {
      const done =
        kind === 'success'
          ? Haptics.notification({ type: NotificationType.Success })
          : Haptics.impact({ style: kind === 'light' ? ImpactStyle.Light : kind === 'hurt' ? ImpactStyle.Medium : ImpactStyle.Heavy });
      done.catch(() => undefined);
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(WEB_PATTERN[kind]);
  } catch {
    // No vibrator, a denied permission, a browser that throws on it — all just silence.
  }
}
