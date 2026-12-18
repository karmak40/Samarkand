import { t } from '../i18n';
import { CARNAGE } from '../world/carnage';

/**
 * The hunter who comes for the monster — Carnage experiment (`world/carnage.ts`).
 *
 * One named champion per profile, waiting a few rooms into a campaign run. Kill him
 * and the guild sends a stronger one; die while he still stands and *he* comes back,
 * a rank higher and with one more win over you to his name. The story writes itself
 * out of two numbers, which is the whole appeal: no script, just a grudge.
 */
export interface NemesisState {
  /** Picks the name. A new hunter is a new seed. */
  seed: number;
  rank: number;
  /** Runs he has ended. */
  victories: number;
}

const NAME_COUNT = 10;
const EPITHET_COUNT = 8;

export function newNemesis(seed: number, rank = 1): NemesisState {
  return { seed: seed >>> 0, rank: Math.max(1, Math.min(CARNAGE.nemesisMaxRank, rank)), victories: 0 };
}

export function nemesisName(n: NemesisState): string {
  const name = t(`nemesis.name.${n.seed % NAME_COUNT}`);
  const epithet = t(`nemesis.epithet.${Math.floor(n.seed / NAME_COUNT) % EPITHET_COUNT}`);
  return `${name} ${epithet}`;
}

/** He fell: the next hunter is a stranger, and stronger. */
export function afterNemesisSlain(n: NemesisState): NemesisState {
  return newNemesis(Math.imul(n.seed, 2654435761) + 97, n.rank + 1);
}

/** He outlived you: the same man, a rank higher, one more win. */
export function afterNemesisWon(n: NemesisState): NemesisState {
  return { seed: n.seed, rank: Math.min(CARNAGE.nemesisMaxRank, n.rank + 1), victories: n.victories + 1 };
}

/** Health multiplier over his archetype at this rank. */
export function nemesisHpScale(rank: number): number {
  return CARNAGE.nemesisHpBase + (rank - 1) * CARNAGE.nemesisHpPerRank;
}

export function nemesisBounty(rank: number): number {
  return CARNAGE.nemesisBountyBase + rank * CARNAGE.nemesisBountyPerRank;
}

/** A save's nemesis, or null if absent or broken. */
export function sanitizeNemesis(raw: unknown): NemesisState | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Partial<NemesisState>;
  if (typeof d.seed !== 'number' || typeof d.rank !== 'number' || typeof d.victories !== 'number') return null;
  return {
    seed: Math.floor(d.seed) >>> 0,
    rank: Math.max(1, Math.min(CARNAGE.nemesisMaxRank, Math.floor(d.rank))),
    victories: Math.max(0, Math.floor(d.victories)),
  };
}
