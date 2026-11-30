import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * The profile, off the phone.
 *
 * `durable.ts` keeps a second copy of the save inside the app's own data, which
 * survives the OS evicting WebView storage but not a reinstall or a new phone. This
 * is the copy that does — one per platform, each the cheapest thing that platform
 * already gives every app for free:
 *
 *  - **iOS:** iCloud key-value storage (`NSUbiquitousKeyValueStore`), through the
 *    small `CloudSave` plugin in `ios/App/App/SceneDelegate.swift`. Up to 1 MB,
 *    synced across the player's devices, kept across a reinstall. No sign-in screen:
 *    the player's Apple ID is the account.
 *  - **Android:** nothing to call. Android Auto Backup copies the Capacitor
 *    Preferences file (`durable.ts` writes the save there) to the player's Google
 *    Drive and puts it back on reinstall and on a new phone; which files go is set by
 *    `res/xml/backup_rules.xml` and `data_extraction_rules.xml`. It is daily rather
 *    than instant, and it needs the player's device backup on — the default.
 *
 * Only the profile travels. The suspended run (`samarkand.run.v1`) is a run on this
 * device, and the locale is a choice about this device.
 */

interface CloudSavePlugin {
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
  remove(options: { key: string }): Promise<void>;
}

const CloudSave = registerPlugin<CloudSavePlugin>('CloudSave');

/** The one key that goes to the cloud. */
export const CLOUD_KEY = 'samarkand.save.v1';

function available(): boolean {
  return Capacitor.getPlatform() === 'ios' && Capacitor.isPluginAvailable('CloudSave');
}

/** Push the profile up. Fire-and-forget, like every mirror. */
export function pushCloud(value: string | null): void {
  if (!available()) return;
  const done = value === null ? CloudSave.remove({ key: CLOUD_KEY }) : CloudSave.set({ key: CLOUD_KEY, value });
  done.catch((error: unknown) => console.warn('[samarkand] cloud save failed:', error));
}

/**
 * How far along a profile is, as a tuple compared left to right.
 *
 * Not the newest one: a phone picked up after a reinstall writes a fresh profile the
 * moment the game boots, and "newest" would then throw away a year of play for a
 * minute of it. Runs played is the measure that only ever grows with play; total
 * playtime breaks a tie between two copies of the same run count; the timestamp last.
 */
export function progressRank(json: string | null): [number, number, number] | null {
  if (!json) return null;
  try {
    const data = JSON.parse(json) as { lifetime?: { runs?: unknown; totalPlaytime?: unknown }; updatedAt?: unknown };
    if (!data || typeof data !== 'object') return null;
    const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    return [num(data.lifetime?.runs), num(data.lifetime?.totalPlaytime), num(data.updatedAt)];
  } catch {
    return null;
  }
}

/** Which of two profiles to keep: `'local'`, `'cloud'`, or `'same'` when they match. */
export function pickProfile(local: string | null, cloud: string | null): 'local' | 'cloud' | 'same' {
  if (local === cloud) return 'same';
  const a = progressRank(local);
  const b = progressRank(cloud);
  if (!b) return 'local';
  if (!a) return 'cloud';
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i]! > b[i]! ? 'local' : 'cloud';
  }
  return 'local';
}

/**
 * Settle the local profile against the cloud one at boot, before it is read.
 *
 * Returns true when the cloud copy replaced the local one. Any failure leaves the
 * local profile exactly as it was: no cloud is never a reason to lose a save.
 */
export async function reconcileCloud(writeLocal: (value: string) => void): Promise<boolean> {
  if (!available()) return false;
  try {
    const local = localStorage.getItem(CLOUD_KEY);
    const { value: cloud } = await CloudSave.get({ key: CLOUD_KEY });
    const pick = pickProfile(local, cloud);
    if (pick === 'cloud' && cloud) {
      writeLocal(cloud);
      return true;
    }
    if (pick === 'local' && local) pushCloud(local);
    return false;
  } catch (error) {
    console.warn('[samarkand] cloud reconcile failed:', error);
    return false;
  }
}
