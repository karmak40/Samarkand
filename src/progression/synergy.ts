import { SYNERGIES, type SynergyDef } from '../balance';
import { t } from '../i18n';
import { type BehaviorFlag, type StatSheet } from './stats';

export { SYNERGIES, type SynergyDef };

const BY_ID = new Map(SYNERGIES.map((s) => [s.id, s]));

export function getSynergy(id: string): SynergyDef | undefined {
  return BY_ID.get(id);
}

export function synergyName(def: SynergyDef): string {
  return t(`synergy.${def.id}.name`);
}

export function synergyDescription(def: SynergyDef): string {
  return t(`synergy.${def.id}.desc`);
}

/** Every slot of the recipe met, by what `has` says is held. */
function satisfied(def: SynergyDef, has: (flag: BehaviorFlag) => boolean): boolean {
  return def.requires.every((slot) => slot.some(has));
}

/**
 * The synergies a pick would complete: not met now, met once `behaviors` are
 * added. What the draft screens badge a card or mutation with.
 */
export function synergiesCompletedBy(stats: StatSheet, behaviors: readonly BehaviorFlag[] | undefined): SynergyDef[] {
  if (!behaviors || behaviors.length === 0) return [];
  const now = (flag: BehaviorFlag): boolean => stats.has(flag);
  const after = (flag: BehaviorFlag): boolean => stats.has(flag) || behaviors.includes(flag);
  return SYNERGIES.filter((def) => !satisfied(def, now) && satisfied(def, after));
}

/**
 * Which synergies a monster has formed, kept in step with its behaviours.
 *
 * `refresh` is cheap — a handful of map lookups — so the monster calls it every
 * frame rather than every system that can add a behaviour (cards, mutations,
 * relics, a resumed checkpoint) having to remember to. A synergy whose recipe
 * stops being met (a relic's form wore off) is taken away again, so a granted
 * behaviour can never outlive its reason.
 */
export class SynergyTracker {
  private readonly active = new Set<string>();

  has(id: string): boolean {
    return this.active.has(id);
  }

  get list(): SynergyDef[] {
    return SYNERGIES.filter((def) => this.active.has(def.id));
  }

  /** Bring the granted behaviours in line with `stats`; returns synergies newly formed. */
  refresh(stats: StatSheet): SynergyDef[] {
    const formed: SynergyDef[] = [];
    for (const def of SYNERGIES) {
      const met = satisfied(def, (flag) => stats.has(flag));
      const held = this.active.has(def.id);
      if (met && !held) {
        this.active.add(def.id);
        stats.addBehavior(def.grants);
        formed.push(def);
      } else if (!met && held) {
        this.active.delete(def.id);
        stats.removeBehavior(def.grants);
      }
    }
    return formed;
  }
}
