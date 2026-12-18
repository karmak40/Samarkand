import { BASE_STATS, STAT_CEILINGS, STAT_FLOORS } from '../balance';
import { type DamageType, type PlayerDamageType } from '../combat/damage';
import { clamp } from '../core/math';
import { t } from '../i18n';

/**
 * Every number that a skill, mutation or meta upgrade is allowed to touch.
 * Adding a stat here and giving it a base value is all that's needed to make it
 * modifiable — the skill system addresses stats purely by key.
 */
export type StatKey =
  // survivability
  | 'maxHp'
  | 'hpRegen'
  | 'lifesteal'
  | 'armor'
  | 'dodge'
  | 'thorns'
  | 'shieldOnRoom'
  // movement
  | 'moveSpeed'
  | 'dashCharges'
  | 'dashCooldown'
  | 'dashDistance'
  // offence
  | 'damage'
  | 'attackSpeed'
  | 'critChance'
  | 'critDamage'
  | 'armorPen'
  | 'knockback'
  | 'executeThreshold'
  // projectiles
  | 'projectiles'
  | 'projectileSpeed'
  | 'projectileSize'
  | 'pierce'
  | 'bounce'
  | 'range'
  | 'spread'
  // effects
  | 'areaSize'
  | 'statusPower'
  | 'statusDuration'
  | 'statusChance'
  // economy
  | 'pickupRadius'
  | 'soulGain'
  | 'healingReceived'
  // per-element damage multipliers (additive fractions, 0 = no bonus)
  | 'dmgPhysical'
  | 'dmgFire'
  | 'dmgPoison'
  | 'dmgFrost'
  | 'dmgLightning'
  | 'dmgUnholy'
  // per-element conversion: fraction of base damage *added* as that element
  | 'convFire'
  | 'convPoison'
  | 'convFrost'
  | 'convLightning'
  | 'convUnholy'
  // resistances (fractions, 0..1)
  | 'resPhysical'
  | 'resFire'
  | 'resPoison'
  | 'resFrost'
  | 'resLightning'
  | 'resUnholy'
  | 'resHoly';

/**
 * Behaviour switches. Unlike stats these are not numbers — they turn extra logic on.
 * Most are also counters (see `StatSheet.count`) so taking a skill twice stacks.
 */
export type BehaviorFlag =
  | 'ricochet'
  | 'homing'
  | 'explodeOnKill'
  | 'burningGround'
  | 'poisonCloud'
  | 'chainLightning'
  | 'frostNova'
  | 'soulHarvest'
  | 'orbitingSpawn'
  | 'rageAtLowHp'
  | 'executeWeak'
  | 'bleedOnCrit'
  | 'curseOnHit'
  | 'fearOnKill'
  | 'deathBlossom'
  | 'devourCorpses'
  | 'razeBuildings'
  | 'terrorAura'
  | 'secondWind'
  | 'glassCannon'
  | 'raiseThrall'
  | 'possess'
  // Granted only by synergies (see `progression/synergy.ts`), never by a card.
  | 'synFuneralPyre'
  | 'synSmolderingPlague'
  | 'synShatter'
  | 'synReaper'
  | 'synStormSwarm'
  | 'synDreadGaze'
  | 'synFrozenStorm'
  | 'synBloodHarvest';

export interface StatModifier {
  key: StatKey;
  /** Added to the base before multipliers. */
  flat?: number;
  /** Additive fraction: two +0.2 mods give x1.4, not x1.44. Keeps stacking readable. */
  mult?: number;
  /** Where this came from, so the UI can group and the stats screen can explain. */
  source: string;
}

/** Display label for a stat, e.g. in the build sheet. */
export function statLabel(key: StatKey): string {
  return t(`stat.${key}`);
}

/** Stats shown as percentages in the UI rather than raw numbers. */
export const PERCENT_STATS = new Set<StatKey>([
  'lifesteal',
  'dodge',
  'critChance',
  'critDamage',
  'armorPen',
  'executeThreshold',
  'statusChance',
  'healingReceived',
  'dmgPhysical',
  'dmgFire',
  'dmgPoison',
  'dmgFrost',
  'dmgLightning',
  'dmgUnholy',
  'convFire',
  'convPoison',
  'convFrost',
  'convLightning',
  'convUnholy',
  'resPhysical',
  'resFire',
  'resPoison',
  'resFrost',
  'resLightning',
  'resUnholy',
  'resHoly',
]);

/** Stats where a lower value is an improvement (used for green/red colouring). */
export const LOWER_IS_BETTER = new Set<StatKey>(['dashCooldown', 'spread']);

// Base values, floors and ceilings for every stat live in `../balance` now --
// re-exporting keeps every existing `from './stats'` import working unchanged.
export { BASE_STATS, STAT_FLOORS, STAT_CEILINGS };

const STAT_KEYS = Object.keys(BASE_STATS) as StatKey[];

const CONVERSION_KEY: Record<Exclude<PlayerDamageType, 'physical'>, StatKey> = {
  fire: 'convFire',
  poison: 'convPoison',
  frost: 'convFrost',
  lightning: 'convLightning',
  unholy: 'convUnholy',
};

const DAMAGE_MULT_KEY: Record<PlayerDamageType, StatKey> = {
  physical: 'dmgPhysical',
  fire: 'dmgFire',
  poison: 'dmgPoison',
  frost: 'dmgFrost',
  lightning: 'dmgLightning',
  unholy: 'dmgUnholy',
};

const RESIST_KEY: Partial<Record<DamageType, StatKey>> = {
  physical: 'resPhysical',
  fire: 'resFire',
  poison: 'resPoison',
  frost: 'resFrost',
  lightning: 'resLightning',
  unholy: 'resUnholy',
  holy: 'resHoly',
};

/**
 * The monster's live stat sheet.
 *
 * Values are recomputed lazily from the modifier list rather than mutated in place.
 * That means a skill can be removed cleanly (for future "curse" mechanics) and the
 * stats screen can always show exactly which source contributed what.
 */
export class StatSheet {
  private readonly base: Record<StatKey, number>;
  private readonly modifiers: StatModifier[] = [];
  private readonly cache = { ...BASE_STATS };
  private dirty = true;

  /** Behaviour switches with a stack count. Zero means "off". */
  private readonly behaviors = new Map<BehaviorFlag, number>();

  constructor(base: Partial<Record<StatKey, number>> = {}) {
    this.base = { ...BASE_STATS, ...base };
  }

  addModifier(mod: StatModifier): void {
    this.modifiers.push(mod);
    this.dirty = true;
  }

  addModifiers(mods: readonly StatModifier[]): void {
    for (const m of mods) this.modifiers.push(m);
    this.dirty = true;
  }

  removeBySource(source: string): void {
    for (let i = this.modifiers.length - 1; i >= 0; i--) {
      if (this.modifiers[i]!.source === source) this.modifiers.splice(i, 1);
    }
    this.dirty = true;
  }

  /** Permanently shift a base value (meta upgrades use this). */
  setBase(key: StatKey, value: number): void {
    this.base[key] = value;
    this.dirty = true;
  }

  getBase(key: StatKey): number {
    return this.base[key];
  }

  get(key: StatKey): number {
    if (this.dirty) this.recompute();
    return this.cache[key];
  }

  /** Rounded integer read, for counts like projectiles and pierce. */
  getInt(key: StatKey): number {
    return Math.round(this.get(key));
  }

  private recompute(): void {
    const flat: Partial<Record<StatKey, number>> = {};
    const mult: Partial<Record<StatKey, number>> = {};

    for (const mod of this.modifiers) {
      if (mod.flat) flat[mod.key] = (flat[mod.key] ?? 0) + mod.flat;
      if (mod.mult) mult[mod.key] = (mult[mod.key] ?? 0) + mod.mult;
    }

    for (const key of STAT_KEYS) {
      let value = (this.base[key] + (flat[key] ?? 0)) * (1 + (mult[key] ?? 0));

      const floor = STAT_FLOORS[key];
      if (floor !== undefined && value < floor) value = floor;
      const ceiling = STAT_CEILINGS[key];
      if (ceiling !== undefined && value > ceiling) value = ceiling;

      this.cache[key] = value;
    }

    this.dirty = false;
  }

  // ---- behaviours ----------------------------------------------------------

  addBehavior(flag: BehaviorFlag, stacks = 1): void {
    this.behaviors.set(flag, (this.behaviors.get(flag) ?? 0) + stacks);
  }

  /** Counterpart to `addBehavior`, used when a temporary form expires. */
  removeBehavior(flag: BehaviorFlag, stacks = 1): void {
    const next = (this.behaviors.get(flag) ?? 0) - stacks;
    if (next > 0) this.behaviors.set(flag, next);
    else this.behaviors.delete(flag);
  }

  has(flag: BehaviorFlag): boolean {
    return (this.behaviors.get(flag) ?? 0) > 0;
  }

  count(flag: BehaviorFlag): number {
    return this.behaviors.get(flag) ?? 0;
  }

  behaviorList(): BehaviorFlag[] {
    return [...this.behaviors.entries()].filter(([, n]) => n > 0).map(([f]) => f);
  }

  // ---- derived combat values ----------------------------------------------

  /** Total multiplier applied to a packet of the given element. */
  damageMultiplierFor(type: DamageType): number {
    const key = DAMAGE_MULT_KEY[type as PlayerDamageType];
    if (!key) return 1;
    return 1 + this.get(key);
  }

  /** Conversion fractions for every non-physical element that has any. */
  conversions(): Array<{ type: PlayerDamageType; fraction: number }> {
    const out: Array<{ type: PlayerDamageType; fraction: number }> = [];
    for (const [type, key] of Object.entries(CONVERSION_KEY) as Array<
      [Exclude<PlayerDamageType, 'physical'>, StatKey]
    >) {
      const fraction = this.get(key);
      if (fraction > 0) out.push({ type, fraction });
    }
    return out;
  }

  resistances(): Partial<Record<DamageType, number>> {
    const out: Partial<Record<DamageType, number>> = {};
    for (const [type, key] of Object.entries(RESIST_KEY) as Array<[DamageType, StatKey]>) {
      const value = this.get(key);
      if (value !== 0) out[type] = value;
    }
    return out;
  }

  /** Seconds between auto-attacks. */
  attackInterval(): number {
    return 1 / this.get('attackSpeed');
  }

  /** Every modifier grouped by source, for the run summary screen. */
  modifiersBySource(): Map<string, StatModifier[]> {
    const grouped = new Map<string, StatModifier[]>();
    for (const mod of this.modifiers) {
      const list = grouped.get(mod.source);
      if (list) list.push(mod);
      else grouped.set(mod.source, [mod]);
    }
    return grouped;
  }

  /** Snapshot of every stat, for the end-of-run report. */
  snapshot(): Record<StatKey, number> {
    if (this.dirty) this.recompute();
    return { ...this.cache };
  }

  /**
   * What each of `mods` would resolve to if added on top of the current modifiers,
   * without touching the live sheet. Used by the card/mutation draft UI to preview a
   * pick before it's taken.
   */
  previewWith(mods: readonly { key: StatKey; flat?: number; mult?: number }[]): Partial<Record<StatKey, number>> {
    const flat: Partial<Record<StatKey, number>> = {};
    const mult: Partial<Record<StatKey, number>> = {};
    for (const mod of this.modifiers) {
      if (mod.flat) flat[mod.key] = (flat[mod.key] ?? 0) + mod.flat;
      if (mod.mult) mult[mod.key] = (mult[mod.key] ?? 0) + mod.mult;
    }
    for (const mod of mods) {
      if (mod.flat) flat[mod.key] = (flat[mod.key] ?? 0) + mod.flat;
      if (mod.mult) mult[mod.key] = (mult[mod.key] ?? 0) + mod.mult;
    }

    const out: Partial<Record<StatKey, number>> = {};
    for (const mod of mods) {
      if (out[mod.key] !== undefined) continue;
      let value = (this.base[mod.key] + (flat[mod.key] ?? 0)) * (1 + (mult[mod.key] ?? 0));
      const floor = STAT_FLOORS[mod.key];
      if (floor !== undefined && value < floor) value = floor;
      const ceiling = STAT_CEILINGS[mod.key];
      if (ceiling !== undefined && value > ceiling) value = ceiling;
      out[mod.key] = value;
    }
    return out;
  }
}

/**
 * The value range a stat bar should draw against for `key`: the worst case the track
 * represents and the best. `referenceValue` (the larger of a before/after pair) sizes
 * the ceiling for stats with no hard `STAT_CEILINGS` entry, so an uncapped stat like
 * `damage` still leaves visible headroom instead of always reading "full".
 */
export function statBarRange(key: StatKey, referenceValue: number): { worst: number; best: number } {
  const base = BASE_STATS[key];
  const floor = STAT_FLOORS[key] ?? 0;
  if (LOWER_IS_BETTER.has(key)) {
    return { worst: Math.max(base, referenceValue), best: floor };
  }
  const worst = Math.min(0, floor);
  const best = STAT_CEILINGS[key] ?? Math.max(base * 3, referenceValue * 1.15, floor * 3, worst + 1);
  return { worst, best };
}

/** Maps a stat value into a 0..1 bar fraction over a range from `statBarRange`. */
export function statBarFraction(value: number, range: { worst: number; best: number }): number {
  if (range.worst === range.best) return 1;
  return clamp((value - range.worst) / (range.best - range.worst), 0, 1);
}

/** Format a stat for display, respecting percent/integer conventions. */
export function formatStat(key: StatKey, value: number): string {
  if (PERCENT_STATS.has(key)) return `${(value * 100).toFixed(0)}%`;
  if (key === 'projectiles' || key === 'pierce' || key === 'bounce' || key === 'dashCharges') {
    return value.toFixed(0);
  }
  if (key === 'attackSpeed') return `${value.toFixed(2)}/${t('unit.secondsAbbrev')}`;
  if (key === 'dashCooldown') return `${value.toFixed(1)}${t('unit.secondsAbbrev')}`;
  if (Math.abs(value) >= 100) return value.toFixed(0);
  return value.toFixed(1);
}
