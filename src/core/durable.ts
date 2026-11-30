import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { CLOUD_KEY, pushCloud, reconcileCloud } from './cloud';

/**
 * A second copy of the profile, outside the WebView.
 *
 * Everything the game keeps lives in `localStorage`, which inside a native shell is
 * the WebView's own store — and that is the first thing the OS reaches for when it
 * needs space. iOS evicts WebKit storage of apps left unused under storage pressure;
 * Android's "clear cache" in some launchers takes it too. Losing the profile there
 * means losing every unlock, trial and record the player ever earned.
 *
 * So on a native build every write is mirrored into Capacitor Preferences
 * (SharedPreferences / UserDefaults — app data the OS does not evict), and at boot a
 * key missing from `localStorage` is put back from that copy before anything reads it.
 *
 * `localStorage` stays the one the game actually reads, synchronously, as before: the
 * mirror is write-behind and fire-and-forget. When both copies exist, `localStorage`
 * wins — it is always written first, so it is never the older one.
 *
 * On the web all of this is a no-op: there is nothing sturdier to mirror into.
 */

/** Every key worth surviving an eviction. */
export const DURABLE_KEYS = ['samarkand.save.v1', 'samarkand.run.v1', 'samarkand.locale', 'samarkand.player'] as const;
export type DurableKey = (typeof DURABLE_KEYS)[number];

function native(): boolean {
  return Capacitor.isNativePlatform();
}

/** Mirror one write (or, with `null`, a removal) into the native store. */
export function mirrorDurable(key: DurableKey, value: string | null): void {
  if (!native()) return;
  if (key === CLOUD_KEY) pushCloud(value);
  const done = value === null ? Preferences.remove({ key }) : Preferences.set({ key, value });
  done.catch((error: unknown) => console.warn('[samarkand] durable mirror failed:', key, error));
}

/**
 * Put back whatever `localStorage` lost. Must finish before the profile is read.
 *
 * Returns the keys it restored, so a caller that read one of them already (the
 * locale is read at module load) knows to read it again.
 */
export async function restoreDurable(): Promise<DurableKey[]> {
  if (!native()) return [];
  const restored: DurableKey[] = [];
  for (const key of DURABLE_KEYS) {
    try {
      const local = localStorage.getItem(key);
      if (local !== null) {
        // Present in both, or only here: make sure the mirror has it too — a profile
        // from a build before this one has never been mirrored at all.
        mirrorDurable(key, local);
        continue;
      }
      const { value } = await Preferences.get({ key });
      if (value === null) continue;
      localStorage.setItem(key, value);
      restored.push(key);
    } catch (error) {
      // One unreadable key costs that key, never the boot.
      console.warn('[samarkand] durable restore failed:', key, error);
    }
  }
  // The cloud copy last: it is compared against whatever the local copies settled on.
  const fromCloud = await reconcileCloud((value) => {
    localStorage.setItem(CLOUD_KEY, value);
    mirrorDurable(CLOUD_KEY, value);
  });
  if (fromCloud && !restored.includes(CLOUD_KEY)) restored.push(CLOUD_KEY);
  return restored;
}
