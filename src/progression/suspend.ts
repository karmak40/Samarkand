import { mirrorDurable } from '../core/durable';
import { type CheckpointBuild, sanitizeCheckpointBuild } from './meta';

/**
 * A campaign run frozen between stops, so the OS killing the app costs a room and
 * not the run — and so that a player can go to the menu and come back.
 *
 * On a phone the game is backgrounded constantly — a call, a message, the lock
 * screen — and Android reclaims a backgrounded WebView's process whenever it likes.
 * Pausing on `visibilitychange` keeps the run while the process lives; this keeps it
 * when the process doesn't.
 *
 * It is not a save of the live arena. A run is fully reproducible from its seed —
 * the map and every arena plan come out of forks of one generator — so what has to
 * be kept is small: where the generators stood, which stops were taken, and what the
 * monster had become. It is written whenever the player stands on the map, and once
 * more on entering a fight, naming that fight as `pendingNodeId`: resuming then drops
 * the player straight back into the start of the very room they were in. They can
 * retry it, but not step around it onto another branch.
 *
 * This is a different thing from the checkpoint (`MetaProgress.checkpoint*`). The
 * checkpoint is a rule of the game — a run that *ended* lets the next one start
 * further in. This is the same run, picked up where the player or the OS left it,
 * and it is gone the moment that run is scored.
 *
 * The Horde is not covered: it is one continuous fight with no "between", and its
 * clock is the score. A Horde run interrupted by the OS is lost, as before.
 */
export interface SuspendedRun {
  version: 1;
  seed: number;
  daily: boolean;
  /** `dailyKey()` the run was started on — a daily from yesterday is not resumable. */
  dailyKey: string;
  ascension: number;
  speciesId: string;

  biome: 1 | 2 | 3;
  difficultyBase: number;
  totalRunRooms: number;
  biomeStartDepth: number;
  /** A short hunt (ends at this land's lord). Missing on older snapshots: the full climb. */
  shortHunt?: boolean;
  /** Whether the run's lands carry omens (`progression/omens.ts`). */
  omens?: boolean;
  /** Max-health multipliers events granted, and the events already met. */
  eventMaxHp?: number[];
  eventsSeen?: string[];
  /** `runRng` exactly as `generateBiome` found it — replays the same map and plans. */
  biomeRngState: number;
  /** ...and where `runRng`, the card pool's and the world's generators are now. */
  runRngState: number;
  skillRngState: number;
  worldRngState: number;

  visitedNodes: number[];
  currentNodeId: number | null;
  /** A fight entered and not yet won: resuming re-enters it. */
  pendingNodeId: number | null;
  /** The room within the biome the player stands before, 1-based — for the menu. */
  room: number;

  build: CheckpointBuild;
  hp: number;
  soulsThisRun: number;
  /** Max-health bought at the market, in purchase order. */
  marketMaxHp: number[];
  boonsTaken: number;
  reviveAdUsed: boolean;

  /** `RunStats.serialize()` — opaque here, `RunStats.restore` validates it. */
  tracker: unknown;
  savedAt: number;
}

export const SUSPEND_KEY = 'samarkand.run.v1';

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isIntOrNull = (v: unknown): v is number | null => v === null || isInt(v);

/**
 * Validate a stored snapshot, field by field.
 *
 * Anything off means no snapshot at all rather than a half-restored run: a resumed
 * run with a wrong map or a wrong monster is worse than the main menu.
 */
export function parseSuspendedRun(raw: string | null): SuspendedRun | null {
  if (!raw) return null;
  let data: Partial<SuspendedRun>;
  try {
    data = JSON.parse(raw) as Partial<SuspendedRun>;
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || data.version !== 1) return null;

  if (!isInt(data.seed) || typeof data.daily !== 'boolean' || typeof data.dailyKey !== 'string') return null;
  if (!isInt(data.ascension) || data.ascension < 0 || typeof data.speciesId !== 'string') return null;
  if (data.biome !== 1 && data.biome !== 2 && data.biome !== 3) return null;
  for (const v of [data.difficultyBase, data.totalRunRooms, data.biomeStartDepth]) {
    if (!isInt(v) || v < 0) return null;
  }
  for (const v of [data.biomeRngState, data.runRngState, data.skillRngState, data.worldRngState]) {
    if (!isInt(v)) return null;
  }
  if (!Array.isArray(data.visitedNodes) || !data.visitedNodes.every(isInt)) return null;
  if (!isIntOrNull(data.currentNodeId) || !isIntOrNull(data.pendingNodeId)) return null;
  if (!isInt(data.room) || data.room < 1) return null;

  const build = sanitizeCheckpointBuild(data.build);
  if (!build) return null;
  if (!isNum(data.hp) || data.hp <= 0 || !isNum(data.soulsThisRun)) return null;
  if (!Array.isArray(data.marketMaxHp) || !data.marketMaxHp.every(isNum)) return null;
  if (!isInt(data.boonsTaken) || typeof data.reviveAdUsed !== 'boolean') return null;
  if (!data.tracker || typeof data.tracker !== 'object') return null;

  return {
    ...(data as SuspendedRun),
    build,
    ...(Array.isArray(data.eventMaxHp) ? { eventMaxHp: data.eventMaxHp.filter(isNum) } : {}),
    ...(Array.isArray(data.eventsSeen) ? { eventsSeen: data.eventsSeen.filter((s) => typeof s === 'string') } : {}),
    savedAt: isNum(data.savedAt) ? data.savedAt : 0,
  };
}

export function loadSuspendedRun(): SuspendedRun | null {
  try {
    return parseSuspendedRun(localStorage.getItem(SUSPEND_KEY));
  } catch {
    return null;
  }
}

export function saveSuspendedRun(run: SuspendedRun): void {
  try {
    const json = JSON.stringify(run);
    localStorage.setItem(SUSPEND_KEY, json);
    mirrorDurable(SUSPEND_KEY, json);
  } catch {
    // A full quota costs the safety net, not the run in progress.
  }
}

export function clearSuspendedRun(): void {
  try {
    localStorage.removeItem(SUSPEND_KEY);
    mirrorDurable(SUSPEND_KEY, null);
  } catch {
    // Nothing to do — a stale snapshot is validated again before it is ever used.
  }
}
