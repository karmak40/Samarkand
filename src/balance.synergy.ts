import { type BehaviorFlag } from './progression/stats';

/**
 * Synergies — two behaviours that, held together, become a third.
 *
 * A recipe is written in behaviours, not card ids, so a card and a mutation that
 * grant the same behaviour (scorched-earth and magma-core both lay burning ground)
 * open the same synergy, and a starting body that already carries one half (the
 * Brood Mother's spawn) is halfway to its pair from the first room.
 *
 * `requires` is a list of slots; each slot is satisfied by *any* of its
 * behaviours. `grants` is a behaviour of its own that the effect code checks with
 * `stats.has(...)` like any other, so nothing outside `progression/synergy.ts`
 * needs to know a synergy is what switched it on.
 */
export interface SynergyDef {
  /** Also the key of its strings, `synergy.<id>.name` / `.desc`. */
  readonly id: string;
  readonly requires: readonly (readonly BehaviorFlag[])[];
  readonly grants: BehaviorFlag;
  /** Accent for its announcement and its badge on a card. */
  readonly color: string;
}

export const SYNERGIES: readonly SynergyDef[] = [
  { id: 'funeral-pyre', requires: [['explodeOnKill'], ['burningGround']], grants: 'synFuneralPyre', color: '#ff7b31' },
  { id: 'smoldering-plague', requires: [['poisonCloud'], ['burningGround']], grants: 'synSmolderingPlague', color: '#c7d94a' },
  { id: 'shatter', requires: [['frostNova'], ['executeWeak']], grants: 'synShatter', color: '#9fe6ff' },
  { id: 'reaper', requires: [['executeWeak'], ['fearOnKill', 'terrorAura']], grants: 'synReaper', color: '#e0655f' },
  { id: 'storm-swarm', requires: [['orbitingSpawn'], ['chainLightning']], grants: 'synStormSwarm', color: '#b9a6ff' },
  { id: 'dread-gaze', requires: [['terrorAura'], ['curseOnHit']], grants: 'synDreadGaze', color: '#a86cff' },
  { id: 'frozen-storm', requires: [['frostNova'], ['chainLightning']], grants: 'synFrozenStorm', color: '#7fd6ff' },
  { id: 'blood-harvest', requires: [['bleedOnCrit'], ['devourCorpses']], grants: 'synBloodHarvest', color: '#d0343c' },
];

/** The numbers behind each synergy's effect. */
export const SYNERGY_TUNING = {
  /** Funeral pyre: the corpse blast leaves burning ground this much wider than a shot's. */
  pyreRadiusMult: 1.6,
  /** Smoldering plague: the cloud also burns, at this share of a scorched patch's dps. */
  plagueFireDpsMult: 0.8,
  /** Shatter / reaper: execute threshold multiplier on a chilled / frightened target. */
  executeThresholdMult: 2,
  /** ...never above this, so a boss-adjacent elite isn't one tap from full. */
  executeThresholdCap: 0.5,
  /** Storm swarm: each spawn strike arcs this many jumps, at this share of its damage. */
  swarmChainJumps: 2,
  swarmChainDamageFraction: 0.6,
  /** Dread gaze: curse stacks and duration the terror aura lays on everything in reach. */
  gazeCurseStacks: 2,
  gazeCurseDuration: 3,
  /** Frozen storm: shock stacks and duration the frost nova adds. */
  stormShockStacks: 2,
  stormShockDuration: 3,
  /** Blood harvest: blood dropped by a bleeding corpse, as a multiple of the usual. */
  bloodHarvestMult: 2,
};
