import { RNG } from '../core/rng';

/**
 * The ash map: everything the monster has burned, kept forever.
 *
 * Three lands around Samarkand, each a scatter of villages that go dark one by one
 * as settlements fall in that land — outer ones first, so the fire visibly creeps in
 * on the city. Samarkand itself has seven towers; each campaign victory brings one
 * down. Nothing here is a reward: it is progress the player can see from the title
 * screen, which numbers in a chronicle are not.
 */
export const ASHES = {
  villagesPerLand: 48,
  towers: 7,
} as const;

export interface AshesState {
  /** Settlements fallen in each land, ever. */
  burned: [number, number, number];
}

export function newAshes(): AshesState {
  return { burned: [0, 0, 0] };
}

export function burnSettlement(state: AshesState, biome: 1 | 2 | 3): void {
  state.burned[biome - 1] = (state.burned[biome - 1] ?? 0) + 1;
}

export function totalBurned(state: AshesState): number {
  return state.burned[0] + state.burned[1] + state.burned[2];
}

export function towersFallen(victories: number): number {
  return Math.max(0, Math.min(ASHES.towers, Math.floor(victories)));
}

export function sanitizeAshes(raw: unknown): AshesState {
  const state = newAshes();
  if (!raw || typeof raw !== 'object') return state;
  const burned = (raw as { burned?: unknown }).burned;
  if (!Array.isArray(burned)) return state;
  for (let i = 0; i < 3; i++) {
    const v: unknown = burned[i];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) state.burned[i] = Math.min(1_000_000, Math.floor(v));
  }
  return state;
}

/** One village on the map, in unit space: the city at (0,0), the map's rim at radius 1. */
export interface AshVillage {
  x: number;
  y: number;
  land: 1 | 2 | 3;
  /** Its place in the burning order within its land: 0 burns first. */
  order: number;
}

let layout: AshVillage[] | null = null;

/**
 * Where the villages sit. Fixed for every player — it is a map of the world, not of a
 * run — and computed once. Each land is a third of the ring around the city; within
 * it, villages burn from the rim inward.
 */
export function ashLayout(): readonly AshVillage[] {
  if (layout) return layout;
  const rng = new RNG(0x5a3a7c);
  const out: AshVillage[] = [];
  for (const land of [1, 2, 3] as const) {
    // Land 1 to the south, where every hunt begins; the others clockwise from it.
    const centre = Math.PI / 2 + (land - 1) * ((Math.PI * 2) / 3);
    const spots: Array<{ x: number; y: number; r: number }> = [];
    for (let i = 0; i < ASHES.villagesPerLand; i++) {
      const angle = centre + rng.range(-0.95, 0.95);
      const r = 0.3 + Math.sqrt(rng.next()) * 0.66;
      spots.push({ x: Math.cos(angle) * r, y: Math.sin(angle) * r, r });
    }
    spots.sort((a, b) => b.r - a.r);
    spots.forEach((s, order) => out.push({ x: s.x, y: s.y, land, order }));
  }
  layout = out;
  return out;
}
