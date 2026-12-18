import type { DamageType } from '../combat/damage';

/**
 * The name a run earns the monster — "the Village-Eater", "the Puppeteer" — read off
 * how it actually played, shown on the results and the postcard.
 *
 * Rules run rarest first, so the name says what was special about this run rather
 * than what every run has. Ids only; the words are `epithet.<id>` in the dictionaries.
 */
export interface EpithetInput {
  kills: number;
  buildings: number;
  roomsCleared: number;
  timesHit: number;
  bestKillStreak: number;
  outcome: 'in-progress' | 'victory' | 'death';
  damageByType: Readonly<Record<DamageType, number>>;
  totalDamage: number;
  /** Kills made by risen thralls and by possessed soldiers. */
  thrallKills: number;
  possessedKills: number;
  nemesisSlain: boolean;
}

export const EPITHET_RULES = {
  possessedKills: 8,
  thrallKills: 15,
  buildings: 15,
  elementShare: 0.45,
  streak: 40,
  untouchedMinRooms: 3,
  untouchedHitsPerRoom: 2,
} as const;

const ELEMENTS: ReadonlyArray<[DamageType, string]> = [
  ['fire', 'pyre'],
  ['frost', 'winter'],
  ['lightning', 'storm'],
  ['poison', 'rot'],
  ['unholy', 'unholy'],
];

export function runEpithet(run: EpithetInput): string {
  const r = EPITHET_RULES;
  if (run.nemesisSlain) return 'hunterbane';
  if (run.possessedKills >= r.possessedKills) return 'puppeteer';
  if (run.thrallKills >= r.thrallKills) return 'plague';
  if (run.buildings >= r.buildings) return 'villageEater';
  if (run.totalDamage > 0) {
    for (const [type, id] of ELEMENTS) {
      if (run.damageByType[type] / run.totalDamage >= r.elementShare) return id;
    }
  }
  if (run.bestKillStreak >= r.streak) return 'butcher';
  if (run.roomsCleared >= r.untouchedMinRooms && run.timesHit <= run.roomsCleared * r.untouchedHitsPerRoom) {
    return 'untouched';
  }
  if (run.outcome === 'death' && run.roomsCleared === 0) return 'whelp';
  return 'nameless';
}

export const EPITHET_IDS = [
  'hunterbane',
  'puppeteer',
  'plague',
  'villageEater',
  'pyre',
  'winter',
  'storm',
  'rot',
  'unholy',
  'butcher',
  'untouched',
  'whelp',
  'nameless',
] as const;
