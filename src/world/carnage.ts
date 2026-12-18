import { clamp, type Rect, TAU, type Vec2 } from '../core/math';
import { RNG, seedFrom } from '../core/rng';
import type { PlannedBuilding, PlannedSpawn, RoomPlan } from './roomgen';

/**
 * "Carnage" — an experiment behind a settings switch (Settings → Experiment).
 *
 * The question it exists to answer: does the game feel like being a monster once the
 * monster is big, the settlement is full of people, and a room ends when the place
 * breaks rather than when the last straggler is hunted down? Everything it changes is
 * here or keyed off `CARNAGE`, so it can be judged side by side with the normal game
 * and then either kept, tuned or deleted in one place.
 *
 * - **Crowds.** Each campaign room gets a crowd of frail villagers in clusters around
 *   the houses, on top of its normal garrison.
 * - **Trampling.** The monster's body kills any civilian it touches.
 * - **The settlement falls** once its defenders are dead and enough of its people are:
 *   the survivors scatter and vanish, the houses catch fire, the exit opens.
 * - **The camera comes closer** and the monster grows a little with every level.
 *
 * Daily, Horde and Boss Rush are left alone: they are compared and ranked between
 * players, and a switch only some of them have turned on would make that meaningless.
 */
export const CARNAGE = {
  /** Villagers added to the first room… */
  crowdBase: 28,
  /** …and per room of depth after it. */
  crowdPerDepth: 1.5,
  crowdMax: 55,
  /**
   * A crowd is slower than one frightened peasant: it stumbles, packs, gets in its
   * own way. At full speed a scattered crowd is just thirty separate chases.
   */
  crowdSpeedScale: 0.62,
  /** A crowd is drawn in knots, the way people stand around a house. */
  clusterSize: [4, 9] as const,
  clusterSpread: 46,
  /** No one is standing right where the monster comes in. */
  minDistanceFromEntry: 230,
  /**
   * Chance a crowd villager drops a soul. Souls are experience as well as currency;
   * a full soul each would double the levelling pace and the lair's income at once.
   */
  crowdSoulChance: 0.4,
  /** Rage a crowd kill is worth, as a fraction of a normal kill's. */
  crowdRageScale: 0.3,
  /**
   * Once no defender is standing, the settlement falls when at most this share of its
   * civilians is still alive. Below 1 so the last few are never hunted.
   */
  routAliveFraction: 0.5,
  /** How long a routed villager keeps running before they are gone. */
  routSeconds: 2.2,
  routSpeedScale: 1.5,
  /** Houses set alight when the settlement falls, in seconds of burning. */
  fallFireSeconds: 9,
  /** Monster body growth per level past the first, and its ceiling. */
  growthPerLevel: 0.02,
  growthMax: 0.4,
  /** The narrowest strip of world a phone shows, down from the normal 460. */
  minViewWidth: 360,

  // ---- messengers ------------------------------------------------------------
  /** A messenger outruns the crowd and a plain peasant both: catching one is a chase. */
  messengerSpeedScale: 1.05,
  /** Souls a caught messenger is worth. */
  messengerBounty: 6,
  /** Extra defenders the next settlement fields for each messenger that got through. */
  warnedDefenders: 2,
  /** Messengers set off at the first kill, or this long after the room opens anyway. */
  alarmFallbackSeconds: 7,

  // ---- nemesis ---------------------------------------------------------------
  /** The room of the run (counted from the biome's first) the hunter waits in. */
  nemesisDepths: [2, 3, 4] as const,
  /** Health multiplier at rank 1, and per rank after it. */
  nemesisHpBase: 1.6,
  nemesisHpPerRank: 0.6,
  nemesisDamagePerRank: 0.25,
  nemesisMaxRank: 8,
  /** Souls dropped by a fallen hunter: base plus per rank. */
  nemesisBountyBase: 25,
  nemesisBountyPerRank: 15,

  // ---- foretaste -------------------------------------------------------------
  /** First room of a new profile's first run: what the monster becomes, lent for a room. */
  foretasteDamageMult: 4,
  foretasteMaxHp: 400,
  foretasteMoveSpeed: 0.35,
  foretasteBulk: 1.7,
} as const;

/** How many villagers a room at this depth sends running for help. */
export function messengersFor(index: number): number {
  return Math.min(3, 1 + Math.floor(index / 8));
}

/**
 * Where a messenger runs: the nearest point of the walkable edge, a little inside it
 * so the spot can actually be reached.
 */
export function escapeTarget(from: Vec2, bounds: Rect, inset: number): Vec2 {
  const pad = inset + 24;
  const left = from.x - (bounds.x + pad);
  const right = bounds.x + bounds.w - pad - from.x;
  const top = from.y - (bounds.y + pad);
  const bottom = bounds.y + bounds.h - pad - from.y;
  const nearest = Math.min(left, right, top, bottom);
  const cx = clamp(from.x, bounds.x + pad, bounds.x + bounds.w - pad);
  const cy = clamp(from.y, bounds.y + pad, bounds.y + bounds.h - pad);
  if (nearest === left) return { x: bounds.x + pad, y: cy };
  if (nearest === right) return { x: bounds.x + bounds.w - pad, y: cy };
  if (nearest === top) return { x: cx, y: bounds.y + pad };
  return { x: cx, y: bounds.y + bounds.h - pad };
}

/** How many villagers a room at this depth gets. */
export function crowdSize(index: number): number {
  return Math.min(CARNAGE.crowdMax, Math.round(CARNAGE.crowdBase + index * CARNAGE.crowdPerDepth));
}

function insideStructure(x: number, y: number, buildings: readonly PlannedBuilding[], pad: number): boolean {
  for (const b of buildings) {
    const r = b.rect;
    if (x > r.x - pad && x < r.x + r.w + pad && y > r.y - pad && y < r.y + r.h + pad) return true;
  }
  return false;
}

/**
 * Where this room's crowd stands.
 *
 * Its own random sequence, seeded from the room, so that turning the experiment on
 * neither moves anything the normal room generator placed nor changes between two
 * visits to the same room.
 */
export function planCrowd(plan: Pick<RoomPlan, 'bounds' | 'buildings' | 'monsterStart' | 'name'>, index: number, seed: string): PlannedSpawn[] {
  const rng = new RNG(seedFrom(`carnage:${seed}:${index}:${plan.name}`));
  const target = crowdSize(index);
  const bounds: Rect = plan.bounds;
  const houses = plan.buildings.filter((b) => b.kind !== 'palisade' && b.kind !== 'wall');
  const out: PlannedSpawn[] = [];

  let guard = 0;
  while (out.length < target && guard++ < 60) {
    const centre = clusterCentre(bounds, houses, plan.monsterStart, rng);
    if (!centre) continue;
    const size = rng.int(CARNAGE.clusterSize[0], CARNAGE.clusterSize[1]);
    for (let i = 0; i < size && out.length < target; i++) {
      const angle = rng.next() * TAU;
      const distance = Math.sqrt(rng.next()) * CARNAGE.clusterSpread;
      const x = clamp(centre.x + Math.cos(angle) * distance, bounds.x + 50, bounds.x + bounds.w - 50);
      const y = clamp(centre.y + Math.sin(angle) * distance, bounds.y + 50, bounds.y + bounds.h - 50);
      if (insideStructure(x, y, plan.buildings, 12)) continue;
      out.push({ id: 'peasant', x, y });
    }
  }
  return out;
}

function clusterCentre(bounds: Rect, houses: readonly PlannedBuilding[], entry: Vec2, rng: RNG): Vec2 | null {
  for (let attempt = 0; attempt < 20; attempt++) {
    let x: number;
    let y: number;
    if (houses.length > 0 && rng.bool(0.7)) {
      const host = rng.pick(houses);
      const angle = rng.next() * TAU;
      const radius = Math.max(host.rect.w, host.rect.h) / 2 + rng.range(30, 70);
      x = host.rect.x + host.rect.w / 2 + Math.cos(angle) * radius;
      y = host.rect.y + host.rect.h / 2 + Math.sin(angle) * radius;
    } else {
      x = rng.range(bounds.x + 100, bounds.x + bounds.w - 100);
      y = rng.range(bounds.y + 100, bounds.y + bounds.h - 100);
    }
    if (x < bounds.x + 60 || x > bounds.x + bounds.w - 60 || y < bounds.y + 60 || y > bounds.y + bounds.h - 60) continue;
    if (Math.hypot(x - entry.x, y - entry.y) < CARNAGE.minDistanceFromEntry) continue;
    return { x, y };
  }
  return null;
}

/** What the fall rule needs to know about who is still standing. */
export interface Garrison {
  defendersAlive: number;
  civiliansAlive: number;
  civiliansAtStart: number;
}

/**
 * Whether the settlement has fallen: nobody left to fight, and the people broken.
 *
 * A room with no civilians at all falls with its last defender, like the normal game.
 */
export function settlementFalls(g: Garrison): boolean {
  if (g.defendersAlive > 0) return false;
  if (g.civiliansAlive === 0) return true;
  return g.civiliansAlive <= g.civiliansAtStart * CARNAGE.routAliveFraction;
}

/** The monster's size multiplier at a level. */
export function growthAt(level: number): number {
  return 1 + Math.min(CARNAGE.growthMax, Math.max(0, level - 1) * CARNAGE.growthPerLevel);
}
