import { type BarkKind } from '../world/barks';
import {
  ANCHORITE_ABILITIES,
  BELLRINGER_ABILITIES,
  EARLY_ROOM_DIFFICULTY,
  earlyRoomDifficultyFraction,
  ENEMY_TIER_SCALING,
  HUMAN_ARCHETYPES,
  INQUISITOR_ABILITIES,
  KHAGAN_ABILITIES,
  POSSESSION_TUNING,
  MARTYR_ABILITIES,
  PYROMANCER_ABILITIES,
  RAGE_TUNING,
  WARLORD_ABILITIES,
} from '../balance';
import { type DamagePacket, type DamageResult, type Defenses, type DamageType } from '../combat/damage';
import { type StatusApplication } from '../combat/status';
import { angleDelta, clamp, damp, dist2, TAU } from '../core/math';
import { type RNG } from '../core/rng';
import { t } from '../i18n';
import { hexAlpha, shade } from '../render/monster-render';
import { drawGroundShadow } from '../render/shadow';
import { CARNAGE } from '../world/carnage';
import type { World } from '../world/world';
import type { Building } from './building';
import { Combatant, type DeathContext } from './entity';

/** Distance from a wall at which a fleeing unit starts bending its path off it. */
const FLEE_WALL_AVOID_MARGIN = 140;
/**
 * How hard the wall push competes against "run straight away from the monster".
 * Below 1 a unit already backed into a corner would rather keep facing the wall
 * than turn along it; comfortably above 1 it reliably wins close in, while
 * doing nothing at all out in the open where `wallAvoidance` returns zero.
 */
const FLEE_WALL_AVOID_STRENGTH = 1.8;

/**
 * A ballista/siege-engine's own `speed` stat is 0 — they were built to stand
 * on a platform, not walk — so once that platform falls they borrow this
 * instead of staying frozen where the tower used to be. Slower than a
 * standard archer (146): someone who just lost their emplacement, not built
 * to sprint.
 *
 * The catapult is never mounted at all (see `HUMAN_ARCHETYPES.catapult`), so
 * for it this speed isn't a fallback — it's the only speed the crew ever
 * uses, wheeling the engine into position between shots.
 */
const GROUNDED_TURRET_SPEED = 110;

/** Splash radius of a catapult shot's impact — see `releaseAttack`'s `onExpire`. */
const CATAPULT_BLAST_RADIUS = 100;

export type HumanRole = 'civilian' | 'melee' | 'ranged' | 'support' | 'turret' | 'boss';

export type HumanId =
  | 'peasant'
  | 'militia'
  | 'archer'
  | 'spearman'
  | 'crossbowman'
  | 'torchbearer'
  | 'priest'
  | 'knight'
  | 'ballista'
  | 'rider'
  | 'siegeEngine'
  | 'catapult'
  | 'inquisitor'
  | 'warlord'
  | 'pyromancer'
  | 'khagan'
  | 'flagellant'
  | 'exorcist'
  | 'paladin'
  | 'anchorite'
  | 'martyr'
  | 'bellringer';

/** Every boss the first biome's run can end on. One is drawn per run from the seed. */
export const BOSS_IDS = ['inquisitor', 'warlord', 'pyromancer'] as const;

export type BossId = (typeof BOSS_IDS)[number];

export interface HumanArchetype {
  readonly id: HumanId;
  readonly name: string;
  readonly role: HumanRole;
  /** Balance-file toggle: false removes this unit from the random spawn pool. */
  readonly enabled: boolean;
  readonly hp: number;
  readonly armor: number;
  readonly resist: Partial<Record<DamageType, number>>;
  readonly speed: number;
  readonly radius: number;
  /** Damage of a single attack, before difficulty scaling. */
  readonly damage: DamagePacket[];
  readonly attackRange: number;
  /** Distance the AI tries to hold. Melee units use attackRange instead. */
  readonly preferredRange: number;
  readonly attackCooldown: number;
  /** Telegraph before the hit lands. */
  readonly windup: number;
  readonly recover: number;
  readonly souls: number;
  readonly knockbackResist: number;
  /** Base colours: tunic, skin, metal. */
  readonly tunic: string;
  readonly accent: string;
  /** Applied to the monster on a successful hit. */
  readonly onHitStatuses?: StatusApplication[];
  /** Weight in the spawn table; 0 means "never rolled randomly". */
  readonly spawnWeight: number;
  /** Earliest room index *within its biome* this unit can appear in. */
  readonly minDepth: number;
  /**
   * Earliest biome this unit can appear in. Omitted means biome 1 or 2 — most
   * units predate the war-camp and have nothing biome-specific about them. Kept
   * separate from `minDepth` because a biome picked directly from the menu
   * restarts the depth count from 0, and a war-camp specialist must still show
   * up on room 1 of it.
   *
   * Biome 3 and beyond are exclusive rather than additive: `roomgen.ts`'s
   * `biomeEligible()` treats `minBiome >= 3` as "only ever this exact biome",
   * so the Cathedral's roster never mixes with the villages' or the war-camp's.
   */
  readonly minBiome?: 1 | 2 | 3;
  /** Chance to drop a blood (healing) orb. */
  readonly bloodChance: number;
  /** Chance this unit drops a relic granting a temporary form. */
  readonly relicChance: number;
  readonly courage: number;
}

// The actual roster (stats, damage, spawn gating, ...) lives in `../balance` now —
// re-exporting it keeps every existing `from './human'` / `from '../entities/human'`
// import working unchanged.
export { HUMAN_ARCHETYPES };

type AiState = 'idle' | 'approach' | 'windup' | 'recover' | 'reposition' | 'flee' | 'stunned';

/**
 * A human defender. One class, one state machine; the archetype table decides how
 * it behaves. Civilians flee, melee closes, ranged kites, support heals — all driven
 * by `role` plus a couple of per-archetype numbers.
 */
export class Human extends Combatant {
  readonly archetype: HumanArchetype;
  /** Scales HP and damage with room depth. */
  readonly tier: number;

  private state: AiState = 'idle';
  private stateTimer = 0;
  private attackCooldown = 0;
  /** Direction the unit is facing; visual only, damped toward movement/target. */
  private facing = 0;
  /** Wander target used when the monster is out of sight. */
  private wanderX = 0;
  private wanderY = 0;
  private wanderTimer = 0;
  /** Set once the unit has noticed the monster; alerted units never calm down. */
  private alerted = false;
  private alertDelay = 0;
  /** Which way to turn when both are as good: 1 or -1. See `muster`. */
  side: 1 | -1 = 1;

  /** Panic level 0..1, from fear status or watching allies die. */
  private panic = 0;
  /** Seconds spent running away, used for the stamina cycle and for giving up. */
  private fleeTime = 0;
  /** Seconds since this unit last managed to swing or shoot. */
  private timeSinceAttack = 0;
  /** Seconds left of a stalemate-breaking charge straight at the monster. */
  private charging = 0;
  /** Edge-detects the freeze status so the ice sound plays once, not every frame. */
  private wasFrozen = false;

  // --- obstacle avoidance ---------------------------------------------------
  /** Seconds spent trying to move but going nowhere (walking into a wall). */
  private blockedTime = 0;
  /** While positive, steering is rotated 90° to slide around the obstruction. */
  private avoidTimer = 0;
  private avoidDir = 1;

  /** Animation phase for the walk cycle. */
  private stride = 0;
  private windupProgress = 0;

  /** Boss-only: seconds until the next special ability. */
  private specialTimer = 6;
  private specialIndex = 0;

  untargetable = false;

  /**
   * One of the Carnage experiment's crowd (`world/carnage.ts`): a villager who is
   * scenery as much as a target — worth a soul only now and then, and less rage.
   */
  crowd = false;
  /** Seconds left before a routed villager is gone; null while the settlement holds. */
  private routTimer: number | null = null;

  /** The settlement has fallen: run, and in a moment be gone, without dying. */
  rout(world: World): void {
    if (!this.alive || this.routTimer !== null) return;
    this.bark(world, 'rout');
    this.routTimer = CARNAGE.routSeconds + world.rng.range(0, 0.8);
    this.panic = 1;
    // Nothing left to fight here: the monster's swings go to whoever still is.
    this.untargetable = true;
  }

  get routed(): boolean {
    return this.routTimer !== null;
  }

  /**
   * Carnage: a villager chosen to carry the alarm to the next settlement. Null for
   * everyone else; a point on the arena's edge once they have started running.
   */
  private messengerTarget: { x: number; y: number } | null = null;
  /** Set the moment a messenger reaches the edge — the game reads it, then the body is culled. */
  escaped = false;
  /** Picked to carry the alarm, whether or not they have set off yet. */
  messenger = false;
  /** Whether this one has said its piece as a messenger or a possessed soldier. */
  private voiced = false;

  /** Run for this point on the edge. Nothing but being caught stops them. */
  sendAsMessenger(target: { x: number; y: number }): void {
    this.messengerTarget = target;
    this.alert();
  }

  get carryingAlarm(): boolean {
    return this.messengerTarget !== null && this.alive;
  }

  /** A name drawn over the head — the Carnage nemesis. */
  title: string | null = null;

  /** Possession card: seconds left fighting for the monster; 0 when his own man. */
  possessed = 0;
  private possessedTarget: Human | null = null;
  private possessedCooldown = 0;

  /** Whether a hit can turn this one: a soldier on his feet, not a villager, boss or tower guard. */
  get canBePossessed(): boolean {
    const role = this.archetype.role;
    return (
      this.alive &&
      this.possessed <= 0 &&
      role !== 'civilian' &&
      role !== 'boss' &&
      this.archetype.speed > 0 &&
      !this.mountedOn &&
      this.title === null &&
      this.messengerTarget === null &&
      this.routTimer === null
    );
  }

  possess(): void {
    this.possessed = POSSESSION_TUNING.seconds;
    this.voiced = false;
    this.possessedTarget = null;
    this.panic = 0;
    // The monster's own blows pass him by while he is doing its work.
    this.untargetable = true;
  }

  /**
   * The tower/wall this unit is stationed on, for turrets paired with a watchtower
   * or stronghold. While it stands, hits meant for this unit are redirected to the
   * structure instead — break the wall before the archer on it is actually
   * vulnerable. Cleared automatically once the structure falls (see `Projectile`).
   */
  mountedOn: Building | null = null;

  constructor(id: HumanId, x: number, y: number, tier: number) {
    super();
    const archetype = HUMAN_ARCHETYPES[id];
    this.archetype = archetype;
    this.tier = tier;
    this.x = x;
    this.y = y;
    this.faction = 'human';
    this.radius = archetype.radius;

    // Depth scaling tuned in ../balance's ENEMY_TIER_SCALING. Was 18%/11% HP/damage —
    // that pace made the mid-run rooms (where the enemy count is also ramping up)
    // spike much harder than the player's own growth could keep up with.
    const hpScale =
      Math.pow(ENEMY_TIER_SCALING.hpPerTier, tier) *
      (1 + EARLY_ROOM_DIFFICULTY.hpBonus * earlyRoomDifficultyFraction(tier));
    this.maxHp = archetype.hp * hpScale;
    this.hp = this.maxHp;

    this.wanderX = x;
    this.wanderY = y;
  }

  /**
   * Give this human the quirks that tell it from the one next to it: how long it takes
   * to notice the monster, and which way it turns when either way would do.
   *
   * Handed in from the run rather than rolled here. They decide who moves where in the
   * first second of a fight, so anything the seed doesn't cover — `Math.random`, an
   * entity id, which keeps counting for as long as the page is open — would give two
   * players of the same daily two different fights.
   *
   * @param musterIndex how many humans joined this arena before it; neighbours alternate,
   *   so that a crowd splits around an obstacle instead of queueing at one corner
   */
  muster(rng: RNG, musterIndex: number): void {
    this.alertDelay = 0.1 + rng.next() * 0.5;
    this.side = musterIndex % 2 === 0 ? 1 : -1;
  }

  /** Extra damage on top of depth — the ascension ladder's, 1 otherwise. */
  private damageMultiplier = 1;

  /**
   * Toughen a freshly built human beyond its depth: health and damage multiplied.
   * Called once, before it takes any damage — `hp` is refilled to the new max.
   */
  strengthen(hpMultiplier: number, damageMultiplier: number): void {
    this.maxHp *= hpMultiplier;
    this.hp = this.maxHp;
    this.damageMultiplier *= damageMultiplier;
  }

  get damageScale(): number {
    return (
      Math.pow(ENEMY_TIER_SCALING.damagePerTier, this.tier) *
      (1 + EARLY_ROOM_DIFFICULTY.damageBonus * earlyRoomDifficultyFraction(this.tier)) *
      this.damageMultiplier
    );
  }

  override defenses(): Defenses {
    return {
      armor: this.archetype.armor * (1 + this.tier * ENEMY_TIER_SCALING.armorPerTier),
      resist: this.archetype.resist,
      dodge: 0,
      vulnerability: 1,
    };
  }

  protected override knockbackResistance(): number {
    return this.archetype.knockbackResist;
  }

  protected override onDamaged(world: World, result: DamageResult): void {
    // Getting hit alerts the unit instantly, and rattles the timid ones.
    this.alerted = true;
    this.alertDelay = 0;

    const shock = result.total / this.maxHp;
    this.panic = clamp(this.panic + shock * (1.4 - this.archetype.courage), 0, 1);

    // A big hit interrupts a wind-up: the player is rewarded for pre-empting attacks.
    if (this.state === 'windup' && shock > 0.12 && this.archetype.role !== 'boss') {
      this.state = 'stunned';
      this.stateTimer = 0.25;
    }

    world.decals.splatter(this.x, this.y, result.total * 0.4);
  }

  protected override onDeath(world: World, ctx: DeathContext): void {
    const a = this.archetype;

    world.tracker.recordKill(a.id, a.name, ctx.sourceLabel, ctx.overkill);
    const rage = a.role === 'boss' ? RAGE_TUNING.perBossKill : RAGE_TUNING.perKill;
    world.monster.gainRage(this.crowd ? rage * CARNAGE.crowdRageScale : rage);
    world.sound.kill(this, Math.min(1, this.maxHp / 400));

    world.particles.emit({
      count: a.role === 'boss' ? 60 : 14,
      x: this.x,
      y: this.y,
      color: '#7d1418',
      shape: 'blob',
      speed: [70, 300],
      size: [2, 6],
      life: [0.3, 0.8],
      gravity: 400,
    });
    world.decals.splatter(this.x, this.y, 40 + this.maxHp * 0.1);

    if (!this.crowd || world.rng.next() < CARNAGE.crowdSoulChance) {
      world.spawnPickup('soul', this.x, this.y, a.souls * (1 + this.tier * 0.1));
    }
    if (!this.crowd && world.rng.next() < a.bloodChance) {
      world.spawnPickup('blood', this.x, this.y, 6 + this.tier);
    }
    // Champions carry relics. Killing the knight is worth the risk beyond its souls.
    if (a.relicChance > 0 && world.rng.next() < a.relicChance) {
      world.spawnBoon(this.x, this.y);
    }

    if (a.role === 'boss') world.camera.shake(16);

    // Nearby survivors witness the kill and lose their nerve.
    const witnesses = world.acquireHumanBuffer();
    world.humansInRadiusInto(this.x, this.y, 190, witnesses);
    for (const other of witnesses) {
      if (other === this || !other.alive) continue;
      other.witnessDeath(1 - other.archetype.courage, world);
    }
    world.releaseHumanBuffer(witnesses);

    world.onHumanKilled?.(this, ctx);
  }

  protected override recordDamage(): void {
    // Damage dealt to humans is recorded centrally in World.onDamageDealt.
  }

  witnessDeath(amount: number, world?: World): void {
    this.alerted = true;
    const before = this.panic;
    this.panic = clamp(this.panic + amount * 0.35, 0, 1);
    // The kill that breaks their nerve is the one they scream about.
    if (world && before <= 0.75 && this.panic > 0.75) this.bark(world, 'witness');
  }

  /**
   * A line over this one's head, if the moment is free (see `world/barks.ts`).
   * Lords have their own voice, and a crowd shouts only when it breaks.
   */
  private bark(world: World, kind: BarkKind): boolean {
    if (this.archetype.role === 'boss') return false;
    if (this.crowd && kind !== 'rout' && kind !== 'witness') return false;
    return world.barks.say(this, kind, world.texts, world.monster, world.camera.visibleRect(-24));
  }

  /** Called by the world when the monster roars, or a building is breached. */
  alert(): void {
    this.alerted = true;
    this.alertDelay = 0;
  }

  override update(dt: number, world: World): void {
    // Bleeding humans lose blood faster while sprinting.
    const dotMultiplier = this.speed > 60 ? 1.6 : 1;
    this.updateCommon(dt, world, dotMultiplier);
    if (!this.alive) return;

    if (this.messengerTarget !== null) {
      const target = this.messengerTarget;
      if (!this.voiced) this.voiced = this.bark(world, 'messenger');
      // Frozen or stunned, the news waits: that is the counterplay a slow monster has.
      if (this.statuses.isIncapacitated()) {
        this.decelerate(dt);
        this.integrate(dt, world);
        return;
      }
      if (Math.hypot(target.x - this.x, target.y - this.y) < 26) {
        // Gone with the news: not a death, so no kill and no soul.
        this.escaped = true;
        this.alive = false;
        return;
      }
      this.state = 'flee';
      this.moveToward(Math.atan2(target.y - this.y, target.x - this.x), dt, CARNAGE.messengerSpeedScale);
      this.integrate(dt, world);
      return;
    }

    if (this.possessed > 0) {
      this.updatePossessed(dt, world);
      return;
    }

    if (this.routTimer !== null) {
      this.routTimer -= dt;
      // Gone, not dead: no kill, no soul, no body — they got away.
      if (this.routTimer <= 0) {
        this.alive = false;
        return;
      }
      const monster = world.monster;
      const away = Math.atan2(this.y - monster.y, this.x - monster.x) + this.side * 0.35;
      const repel = this.wallAvoidance(world);
      const steerX = Math.cos(away) + repel.x * FLEE_WALL_AVOID_STRENGTH;
      const steerY = Math.sin(away) + repel.y * FLEE_WALL_AVOID_STRENGTH;
      this.state = 'flee';
      this.moveToward(Math.atan2(steerY, steerX), dt, CARNAGE.routSpeedScale);
      this.integrate(dt, world);
      return;
    }

    this.panic = Math.max(0, this.panic - dt * 0.12);
    if (this.attackCooldown > 0) this.attackCooldown -= dt;

    // Stalemate breaker. A defender that has been alerted for a long stretch
    // without landing a blow — because it is stuck behind a house, or kiting a
    // player who is also kiting — commits and charges. Without this, the tail of
    // a room degenerates into chasing survivors around buildings.
    //
    // A Rider trips this almost on sight rather than waiting out the room: a horse
    // that patiently jogs into position reads as a slow militiaman, not a charge.
    if (this.alerted && this.archetype.role !== 'civilian' && this.archetype.speed > 0) {
      const patience = this.archetype.id === 'rider' ? 1.4 : 7;
      this.timeSinceAttack += dt;
      if (this.timeSinceAttack > patience) {
        this.timeSinceAttack = 0;
        this.charging = 4;
        this.bark(world, 'charge');
      }
    }
    if (this.charging > 0) this.charging -= dt;

    const monster = world.monster;
    const distance = this.distanceTo(monster);

    if (!this.alerted) {
      const sightRange = 380;
      if (distance < sightRange && world.hasLineOfSight(this.x, this.y, monster.x, monster.y)) {
        this.alertDelay -= dt;
        if (this.alertDelay <= 0) {
          this.alerted = true;
          this.bark(world, this.archetype.role === 'civilian' ? 'spot' : 'arms');
        }
      }
    }

    if (this.statuses.isIncapacitated()) {
      // Ring the ice only on the transition, not every frame it stays frozen.
      if (!this.wasFrozen) {
        this.wasFrozen = true;
        world.sound.freeze(this);
      }
      this.decelerate(dt);
      this.integrate(dt, world);
      return;
    }
    this.wasFrozen = false;

    const feared = this.statuses.isFeared() || this.panic > 0.75;
    if (this.archetype.role === 'boss') this.updateBoss(dt, world, distance);
    else if (feared || this.archetype.role === 'civilian') this.updateFlee(dt, world, distance);
    else this.updateFighter(dt, world, distance);

    this.integrate(dt, world);
  }

  // ---- behaviours ----------------------------------------------------------

  private updateFlee(dt: number, world: World, distance: number): void {
    const monster = world.monster;
    const panicRange = this.archetype.role === 'civilian' ? 300 : 240;

    if (!this.alerted && distance > panicRange) {
      this.wander(dt, world);
      return;
    }

    this.alerted = true;
    this.state = 'flee';

    if (distance < panicRange * 1.6) {
      this.fleeTime += dt;

      // Eventually they simply give out. A cowering villager is trivial to kill,
      // which is the point: the chase has a guaranteed end.
      if (this.fleeTime > 13) {
        this.decelerate(dt, 5);
        this.state = 'flee';
        if (world.rng.next() < dt * 0.8) {
          world.texts.add(this.x, this.y - this.radius * 2, t('text.exhausted'), '#8b8578', 11);
        }
        this.advanceAttack(dt, world, distance);
        return;
      }

      // Stamina cycle: four seconds of sprinting, then two and a half of gasping.
      // Without this, a single terrified peasant can outrun the fight forever and
      // the room ends with a tedious chase across the whole map.
      const winded = this.fleeTime % 6.5 > 4;
      // Occasional gasp so the slowdown is legible rather than feeling like lag.
      if (winded && world.rng.next() < dt * 1.5) {
        world.texts.add(this.x, this.y - this.radius * 2, '…', '#b9b2a2', 12);
      }

      // Run directly away, with a slight tangential bias so crowds fan out
      // instead of forming a single conga line — bent off a nearby wall so
      // that "away from the monster" doesn't double as "into the corner",
      // which otherwise strands them somewhere the monster can then barely
      // land a hit on at all.
      const away = Math.atan2(this.y - monster.y, this.x - monster.x);
      const bias = this.side * 0.45;
      const repel = this.wallAvoidance(world);
      const steerX = Math.cos(away + bias) + repel.x * FLEE_WALL_AVOID_STRENGTH;
      const steerY = Math.sin(away + bias) + repel.y * FLEE_WALL_AVOID_STRENGTH;
      const angle = steerX === 0 && steerY === 0 ? away + bias : Math.atan2(steerY, steerX);
      this.moveToward(angle, dt, winded ? 0.5 : 1.15);
    } else {
      this.fleeTime = Math.max(0, this.fleeTime - dt * 2);
      this.decelerate(dt);
    }

    // Cornered civilians lash out rather than standing still and dying.
    if (
      this.archetype.role === 'civilian' &&
      distance < this.archetype.attackRange &&
      this.attackCooldown <= 0
    ) {
      this.beginAttack(world);
    }
    this.advanceAttack(dt, world, distance);
  }

  /** Angle from this unit straight to the monster — every AI branch steers by it. */
  private angleToMonster(world: World): number {
    const monster = world.monster;
    return Math.atan2(monster.y - this.y, monster.x - this.x);
  }

  /**
   * Gate for starting a new swing: cooldown ready and in range, plus whichever of
   * the two extra checks the caller needs. Both default on, since that's what
   * most roles want; `updateSupport` turns `requireIdle` off (it always has, and
   * that's a real behaviour difference from the other roles, not an oversight
   * this is fixing), and `updateBoss` leaves `hasLos` at its default `true`
   * (never actually checked) since bosses have never required a sightline.
   *
   * Also requires the attacker itself to be on-screen — a hit that came from
   * outside the frame the player is looking at is exactly as unfair as one the
   * monster lands on something it can't see, and `attackRange` alone doesn't
   * guarantee that (a siege engine's reach comfortably clears most viewports).
   * Melee and boss roles are never actually filtered by this in practice; their
   * ranges are short enough to already be on-screen whenever they're in range.
   */
  private canBeginAttack(
    world: World,
    distance: number,
    options: { requireIdle?: boolean; hasLos?: boolean } = {},
  ): boolean {
    const { requireIdle = true, hasLos = true } = options;
    if (requireIdle && (this.state === 'windup' || this.state === 'recover')) return false;
    return (
      this.attackCooldown <= 0 &&
      distance <= this.archetype.attackRange &&
      hasLos &&
      world.isOnScreen(this.x, this.y)
    );
  }

  private updateFighter(dt: number, world: World, distance: number): void {
    const monster = world.monster;
    const a = this.archetype;

    if (!this.alerted) {
      this.wander(dt, world);
      return;
    }

    if (a.role === 'support') {
      this.updateSupport(dt, world, distance);
      return;
    }

    const hasLos = world.hasLineOfSight(this.x, this.y, monster.x, monster.y);
    const toMonster = this.angleToMonster(world);
    // A turret's platform can fall out from under it — it isn't anchored
    // anymore once that happens, so it fights (and needs a sightline) like any
    // other ranged defender instead of standing frozen where the tower was.
    const grounded = a.role === 'turret' && !this.mountedOn?.alive;

    // While charging, everything else is suspended: close the distance.
    if (this.charging > 0 && this.state !== 'windup' && this.state !== 'recover') {
      this.moveToward(toMonster, dt, 1.15);
      this.facing = damp(this.facing, toMonster, 10, dt);
      if (this.canBeginAttack(world, distance, { hasLos: a.role !== 'ranged' || hasLos })) {
        this.beginAttack(world);
      }
      this.advanceAttack(dt, world, distance);
      return;
    }

    switch (this.state) {
      case 'windup':
      case 'recover':
        this.decelerate(dt, 4);
        break;

      case 'reposition': {
        this.stateTimer -= dt;
        this.moveToward(this.wanderAngle(), dt, 0.9);
        if (this.stateTimer <= 0) this.state = 'approach';
        break;
      }

      default: {
        if (a.role === 'turret' && !grounded) {
          this.decelerate(dt);
          break;
        }

        if (a.role === 'ranged' || grounded) {
          // A dismounted turret's own `speed` stat is 0 — it was never meant
          // to walk while mounted — so it borrows a stand-in pace instead.
          const groundedSpeed = grounded ? GROUNDED_TURRET_SPEED : undefined;
          // Kite: back off when too close, close in when out of range or blocked.
          if (!hasLos || distance > a.preferredRange * 1.15) {
            this.moveToward(toMonster, dt, 1, groundedSpeed);
          } else if (distance < a.preferredRange * 0.62) {
            this.moveToward(toMonster + Math.PI, dt, 1.05, groundedSpeed);
          } else {
            // Strafe so archers are moving targets rather than statues.
            this.moveToward(toMonster + (Math.PI / 2) * this.side, dt, 0.55, groundedSpeed);
          }
        } else {
          // Melee units stop at the edge of their reach instead of walking into
          // the monster. Standing inside the player's body looks broken and makes
          // the swing telegraph impossible to read.
          const standoff = this.standoffDistance(monster.radius);
          if (distance > standoff) this.moveToward(toMonster, dt, 1);
          else if (distance < standoff * 0.78) this.moveToward(toMonster + Math.PI, dt, 0.7);
          else this.decelerate(dt, 6);
        }
        break;
      }
    }

    if (this.canBeginAttack(world, distance, { hasLos: (a.role !== 'ranged' && !grounded) || hasLos })) {
      this.beginAttack(world);
    }
    this.advanceAttack(dt, world, distance);

    this.facing = damp(this.facing, toMonster, 10, dt);
  }

  private updateSupport(dt: number, world: World, distance: number): void {
    const monster = world.monster;
    const a = this.archetype;

    // Priests prioritise healing a wounded ally over attacking.
    const wounded = this.findWoundedAlly(world);
    if (wounded && this.attackCooldown <= 0) {
      this.attackCooldown = a.attackCooldown;
      const healAmount = 18 * (1 + this.tier * 0.2);
      wounded.heal(healAmount, world, t('effect.prayer'));
      world.particles.emit({
        count: 12,
        x: wounded.x,
        y: wounded.y,
        color: '#ffe9a8',
        shape: 'spark',
        speed: [20, 90],
        size: [1.5, 3],
        life: [0.4, 0.8],
        additive: true,
        gravity: -80,
      });
      world.arcs.push({ x1: this.x, y1: this.y, x2: wounded.x, y2: wounded.y, life: 0.25 });
      return;
    }

    const toMonster = this.angleToMonster(world);
    if (distance < a.preferredRange * 0.7) this.moveToward(toMonster + Math.PI, dt, 1);
    else if (distance > a.preferredRange * 1.2) this.moveToward(toMonster, dt, 0.9);
    else this.decelerate(dt);

    const hasLos = world.hasLineOfSight(this.x, this.y, monster.x, monster.y);
    if (this.canBeginAttack(world, distance, { requireIdle: false, hasLos })) {
      this.beginAttack(world);
    }
    this.advanceAttack(dt, world, distance);
    this.facing = damp(this.facing, toMonster, 8, dt);
  }

  private updateBoss(dt: number, world: World, distance: number): void {
    const a = this.archetype;
    this.alerted = true;

    this.specialTimer -= dt;
    if (this.specialTimer <= 0 && this.state !== 'windup') {
      this.specialTimer = this.hp / this.maxHp < 0.5 ? 5 : 8;
      this.castSpecial(world);
      return;
    }

    const toMonster = this.angleToMonster(world);

    if (this.state === 'windup' || this.state === 'recover') {
      this.decelerate(dt, 5);
    } else if (distance > a.preferredRange * 1.1) {
      this.moveToward(toMonster, dt, 1);
    } else if (distance < a.preferredRange * 0.55) {
      this.moveToward(toMonster + Math.PI, dt, 0.8);
    } else {
      this.moveToward(toMonster + Math.PI / 2, dt, 0.6);
    }

    if (this.canBeginAttack(world, distance)) this.beginAttack(world);
    this.advanceAttack(dt, world, distance);
    this.facing = damp(this.facing, toMonster, 7, dt);
  }

  /**
   * Boss abilities.
   *
   * Each boss cycles its own set of three, so which one the run ends on changes how
   * the last fight is played rather than just how much health it has.
   */
  private castSpecial(world: World): void {
    this.specialIndex = (this.specialIndex + 1) % 3;

    switch (this.archetype.id) {
      case 'warlord':
        this.castWarlord(world);
        return;
      case 'pyromancer':
        this.castPyromancer(world);
        return;
      case 'khagan':
        this.castKhagan(world);
        return;
      case 'anchorite':
        this.castAnchorite(world);
        return;
      case 'martyr':
        this.castMartyr(world);
        return;
      case 'bellringer':
        this.castBellringer(world);
        return;
      default:
        this.castInquisitor(world);
    }
  }

  /** Melee pressure: a leap, an expanding shockwave, and a bodyguard call. */
  private castWarlord(world: World): void {
    const monster = world.monster;
    const angle = Math.atan2(monster.y - this.y, monster.x - this.x);

    switch (this.specialIndex) {
      case 0: {
        // Telegraphed leap. The landing is what hurts, so it can be walked out of.
        const cfg = WARLORD_ABILITIES.leap;
        const tx = monster.x;
        const ty = monster.y;
        world.particles.ring(tx, ty, '#e0655f', 120, cfg.telegraphSeconds, true);
        world.sound.enemyWindup(this, cfg.windupSoundSeconds);
        world.scheduleDelayed?.(cfg.telegraphSeconds, (w) => {
          if (!this.alive) return;
          this.x = tx;
          this.y = ty;
          w.collideWithWorld(this);
          w.explode(
            tx,
            ty,
            cfg.radius,
            [{ type: 'physical', amount: cfg.damage * this.damageScale }],
            t('effect.warlordLeap'),
            { color: '#e0655f', knockback: cfg.knockback, shake: cfg.shake },
          );
        });
        break;
      }
      case 1: {
        // Shockwave: a ring of low projectiles racing outward along the ground.
        const cfg = WARLORD_ABILITIES.shockwave;
        for (let i = 0; i < cfg.count; i++) {
          const a = (i / cfg.count) * TAU;
          world.spawnProjectile({
            x: this.x + Math.cos(a) * cfg.spawnRadius,
            y: this.y + Math.sin(a) * cfg.spawnRadius,
            angle: a,
            speed: cfg.speed,
            packets: [{ type: 'physical', amount: cfg.damage * this.damageScale }],
            faction: 'human',
            sourceLabel: t('effect.shockwave'),
            radius: cfg.projectileRadius,
            range: cfg.range,
            color: '#c8a08a',
            glow: '#f0d8c0',
            shape: 'rock',
            owner: this,
            knockback: cfg.knockback,
            ignoresWalls: true,
          });
        }
        world.camera.shake(cfg.shake);
        break;
      }
      default: {
        // Bodyguards, not a swarm: two knights are a real problem on their own.
        const cfg = WARLORD_ABILITIES.rally;
        for (let i = 0; i < cfg.count; i++) {
          const a = angle + Math.PI + (i - 0.5) * cfg.angleSpread;
          world.spawnHuman?.(
            'knight',
            this.x + Math.cos(a) * cfg.spawnRadius,
            this.y + Math.sin(a) * cfg.spawnRadius,
            this.tier,
          );
        }
        world.texts.add(this.x, this.y - 40, t('text.warlordRally'), '#e0655f', 18);
        break;
      }
    }
  }

  /** Zone control: burning ground, a fan of bolts, and a ring of fire. */
  private castPyromancer(world: World): void {
    const monster = world.monster;
    const angle = Math.atan2(monster.y - this.y, monster.x - this.x);
    const power = this.damageScale;

    switch (this.specialIndex) {
      case 0: {
        // A trail of fire pools walking toward the player, cutting the arena in two.
        const cfg = PYROMANCER_ABILITIES.firewall;
        for (let i = 1; i <= cfg.poolCount; i++) {
          const distance = i * cfg.spacing;
          const x = this.x + Math.cos(angle) * distance;
          const y = this.y + Math.sin(angle) * distance;
          world.scheduleDelayed?.(i * cfg.staggerSeconds, (w) => {
            w.addGroundHazard({
              x,
              y,
              radius: cfg.hazardRadius,
              life: cfg.life,
              dps: cfg.dps * power,
              type: 'fire',
              color: '#ff7b31',
              sourceLabel: t('effect.firewall'),
              status: {
                id: 'burn',
                duration: cfg.burnDuration,
                stacks: cfg.burnStacks,
                power: cfg.burnPower * power,
                sourceLabel: t('effect.firewall'),
              },
            });
          });
        }
        break;
      }
      case 1: {
        // Fan of bolts: dodgeable sideways, punishing if you back straight up.
        const cfg = PYROMANCER_ABILITIES.emberFan;
        for (let i = -cfg.halfSpread; i <= cfg.halfSpread; i++) {
          world.spawnProjectile({
            x: this.x + Math.cos(angle) * cfg.spawnRadius,
            y: this.y + Math.sin(angle) * cfg.spawnRadius,
            angle: angle + i * cfg.angleStep,
            speed: cfg.speed,
            packets: [{ type: 'fire', amount: cfg.damage * power }],
            faction: 'human',
            sourceLabel: t('effect.emberFan'),
            radius: cfg.projectileRadius,
            range: cfg.range,
            color: '#ff7b31',
            glow: '#ffd27a',
            shape: 'spit',
            owner: this,
            statuses: [
              { id: 'burn', duration: cfg.burnDuration, stacks: 1, power: cfg.burnPower * power, sourceLabel: t('effect.emberFan') },
            ],
          });
        }
        break;
      }
      default: {
        // Ring of fire around itself — you cannot simply stand on top of it.
        const cfg = PYROMANCER_ABILITIES.pyreRing;
        for (let i = 0; i < cfg.count; i++) {
          const a = (i / cfg.count) * TAU;
          world.addGroundHazard({
            x: this.x + Math.cos(a) * cfg.ringRadius,
            y: this.y + Math.sin(a) * cfg.ringRadius,
            radius: cfg.hazardRadius,
            life: cfg.life,
            dps: cfg.dps * power,
            type: 'fire',
            color: '#ff7b31',
            sourceLabel: t('effect.pyreRing'),
          });
        }
        world.particles.ring(this.x, this.y, '#ff7b31', 150, 0.8);
        world.texts.add(this.x, this.y - 40, t('text.pyreRises'), '#ffd27a', 18);
        break;
      }
    }
  }

  private castInquisitor(world: World): void {
    const monster = world.monster;

    switch (this.specialIndex) {
      case 0: {
        // Ring of holy bolts, with a gap the player can dash through.
        const cfg = INQUISITOR_ABILITIES.divineJudgment;
        const gap = world.rng.int(0, cfg.count - 1);
        for (let i = 0; i < cfg.count; i++) {
          if (i === gap || i === (gap + 1) % cfg.count) continue;
          const angle = (i / cfg.count) * TAU;
          world.spawnProjectile({
            x: this.x + Math.cos(angle) * cfg.spawnRadius,
            y: this.y + Math.sin(angle) * cfg.spawnRadius,
            angle,
            speed: cfg.speed,
            packets: [{ type: 'holy', amount: cfg.damage * this.damageScale }],
            faction: 'human',
            sourceLabel: t('effect.divineJudgment'),
            radius: cfg.projectileRadius,
            range: cfg.range,
            color: '#ffe9a8',
            glow: '#fffdf0',
            shape: 'orb',
            owner: this,
          });
        }
        world.particles.ring(this.x, this.y, '#ffe9a8', 60, 0.5);
        world.camera.shake(cfg.shake);
        break;
      }
      case 1: {
        // Consecrated ground under the player's feet, forcing them to move.
        const cfg = INQUISITOR_ABILITIES.consecration;
        const tx = monster.x;
        const ty = monster.y;
        world.particles.ring(tx, ty, '#ffd98a', 90, cfg.telegraphSeconds, true);
        world.scheduleDelayed?.(cfg.telegraphSeconds, (w) => {
          w.explode(
            tx,
            ty,
            cfg.radius,
            [{ type: 'holy', amount: cfg.damage * this.damageScale }],
            t('effect.consecration'),
            { color: '#ffe9a8', hurtsBuildings: false, shake: cfg.shake },
          );
        });
        break;
      }
      default: {
        // Call the faithful.
        const cfg = INQUISITOR_ABILITIES.callFaithful;
        for (let i = 0; i < cfg.count; i++) {
          const angle = (i / cfg.count) * TAU + world.rng.next();
          world.spawnHuman?.(
            world.rng.bool(0.5) ? 'militia' : 'archer',
            this.x + Math.cos(angle) * cfg.spawnRadius,
            this.y + Math.sin(angle) * cfg.spawnRadius,
            this.tier,
          );
        }
        world.texts.add(this.x, this.y - 40, t('text.lightCalls'), '#ffe9a8', 18);
        break;
      }
    }
  }

  /** War-camp pressure: call the horde, a javelin volley, and a blinding sandstorm. */
  private castKhagan(world: World): void {
    const monster = world.monster;
    const angle = Math.atan2(monster.y - this.y, monster.x - this.x);
    const power = this.damageScale;

    switch (this.specialIndex) {
      case 0: {
        // Riders answer the horn rather than the Khagan closing the distance itself.
        const cfg = KHAGAN_ABILITIES.hordeCall;
        for (let i = 0; i < cfg.count; i++) {
          const a = angle + Math.PI + (i - 0.5) * cfg.angleSpread;
          world.spawnHuman?.('rider', this.x + Math.cos(a) * cfg.spawnRadius, this.y + Math.sin(a) * cfg.spawnRadius, this.tier);
        }
        world.texts.add(this.x, this.y - 40, t('text.khaganHorde'), '#d4af37', 18);
        break;
      }
      case 1: {
        // A fan of javelins — dodgeable sideways, like the Pyromancer's bolts, but
        // hitting harder and flying faster to fit a mounted throw.
        const cfg = KHAGAN_ABILITIES.javelinVolley;
        for (let i = -cfg.halfSpread; i <= cfg.halfSpread; i++) {
          world.spawnProjectile({
            x: this.x + Math.cos(angle) * cfg.spawnRadius,
            y: this.y + Math.sin(angle) * cfg.spawnRadius,
            angle: angle + i * cfg.angleStep,
            speed: cfg.speed,
            packets: [{ type: 'physical', amount: cfg.damage * power }],
            faction: 'human',
            sourceLabel: t('effect.javelinVolley'),
            radius: cfg.projectileRadius,
            range: cfg.range,
            color: '#c9a25c',
            glow: '#f0d8a0',
            shape: 'bolt',
            owner: this,
            knockback: cfg.knockback,
          });
        }
        break;
      }
      default: {
        // A ring of blinding dust that doesn't care where you're standing when it
        // lands — the one answer the Khagan has to a player who just kites forever.
        const cfg = KHAGAN_ABILITIES.sandstorm;
        for (let i = 0; i < cfg.count; i++) {
          const a = (i / cfg.count) * TAU;
          world.addGroundHazard({
            x: this.x + Math.cos(a) * cfg.ringRadius,
            y: this.y + Math.sin(a) * cfg.ringRadius,
            radius: cfg.hazardRadius,
            life: cfg.life,
            dps: cfg.dps * power,
            type: 'physical',
            color: '#c9a25c',
            sourceLabel: t('effect.sandstorm'),
          });
        }
        world.particles.ring(this.x, this.y, '#c9a25c', 160, 0.8);
        world.camera.shake(cfg.shake);
        world.texts.add(this.x, this.y - 40, t('text.sandstormRises'), '#e8d4a0', 18);
        break;
      }
    }
  }

  /**
   * Sanctuary, Judgment, Radiance — see `ANCHORITE_ABILITIES`. Where the other
   * bosses punish a position (standing still, standing near a brute, standing
   * in a bolt's path), this one punishes a *distance*: too far during
   * Sanctuary, too close during Radiance, leaving a real band in between
   * that's actually safe — the answer to a player who just kites at max range.
   */
  private castAnchorite(world: World): void {
    const monster = world.monster;
    const angle = Math.atan2(monster.y - this.y, monster.x - this.x);
    const power = this.damageScale;

    switch (this.specialIndex) {
      case 0: {
        // Anchored to where it's cast, not to the boss as it keeps moving —
        // committing to a spot is the whole point, not an aura that follows.
        const cfg = ANCHORITE_ABILITIES.sanctuary;
        world.particles.ring(this.x, this.y, '#d4af37', cfg.initialRadius, 0.6);
        world.holyZones.push({
          x: this.x,
          y: this.y,
          radius: cfg.initialRadius,
          initialRadius: cfg.initialRadius,
          minRadius: cfg.minRadius,
          life: cfg.life,
          maxLife: cfg.life,
          dps: cfg.dps * power,
          invert: true,
        });
        world.texts.add(this.x, this.y - 40, t('text.sanctuaryCalled'), '#d4af37', 18);
        break;
      }
      case 1: {
        const cfg = ANCHORITE_ABILITIES.judgment;
        for (let i = -cfg.halfSpread; i <= cfg.halfSpread; i++) {
          world.spawnProjectile({
            x: this.x + Math.cos(angle) * cfg.spawnRadius,
            y: this.y + Math.sin(angle) * cfg.spawnRadius,
            angle: angle + i * cfg.angleStep,
            speed: cfg.speed,
            packets: [{ type: 'holy', amount: cfg.damage * power }],
            faction: 'human',
            sourceLabel: t('effect.judgment'),
            radius: cfg.projectileRadius,
            range: cfg.range,
            color: '#efe7d2',
            glow: '#ffffff',
            shape: 'bolt',
            owner: this,
            knockback: cfg.knockback,
          });
        }
        break;
      }
      default: {
        const cfg = ANCHORITE_ABILITIES.radiance;
        world.holyZones.push({
          x: this.x,
          y: this.y,
          radius: cfg.radius,
          initialRadius: cfg.radius,
          minRadius: cfg.radius,
          life: cfg.life,
          maxLife: cfg.life,
          dps: cfg.dps * power,
          invert: false,
        });
        world.particles.ring(this.x, this.y, '#ffffff', cfg.radius, 0.4);
        world.camera.shake(6);
        world.texts.add(this.x, this.y - 40, t('text.radianceBurst'), '#ffffff', 18);
        break;
      }
    }
  }

  /**
   * Stigmata, Choir, Ascension — see `MARTYR_ABILITIES`. Two of the three are
   * ground the player has to leave in time; the third fills the arena with
   * bodies that make leaving it harder.
   */
  private castMartyr(world: World): void {
    const monster = world.monster;
    const power = this.damageScale;

    switch (this.specialIndex) {
      case 0: {
        // Wounds open in a line across where the monster stands, perpendicular to
        // her — sidestepping along the line doesn't help, stepping off it does.
        const cfg = MARTYR_ABILITIES.stigmata;
        const across = Math.atan2(monster.y - this.y, monster.x - this.x) + Math.PI / 2;
        for (let i = 0; i < cfg.count; i++) {
          const along = (i - (cfg.count - 1) / 2) * cfg.offset;
          const tx = monster.x + Math.cos(across) * along;
          const ty = monster.y + Math.sin(across) * along;
          world.particles.ring(tx, ty, '#b3262e', cfg.hazardRadius, cfg.telegraphSeconds, true);
          world.scheduleDelayed?.(cfg.telegraphSeconds, (w) => {
            if (!this.alive) return;
            w.addGroundHazard({
              x: tx,
              y: ty,
              radius: cfg.hazardRadius,
              life: cfg.life,
              dps: cfg.dps * power,
              type: 'holy',
              color: '#b3262e',
              sourceLabel: t('effect.stigmata'),
            });
          });
        }
        world.texts.add(this.x, this.y - 40, t('text.stigmataOpen'), '#ff8a8a', 18);
        break;
      }
      case 1: {
        const cfg = MARTYR_ABILITIES.choir;
        const total = cfg.flagellants + cfg.exorcists;
        for (let i = 0; i < total; i++) {
          const a = (i / total) * TAU + world.rng.next() * 0.4;
          world.spawnHuman?.(
            i < cfg.flagellants ? 'flagellant' : 'exorcist',
            this.x + Math.cos(a) * cfg.spawnRadius,
            this.y + Math.sin(a) * cfg.spawnRadius,
            this.tier,
          );
        }
        world.particles.ring(this.x, this.y, '#efe7d2', 120, 0.6);
        world.texts.add(this.x, this.y - 40, t('text.martyrChoir'), '#efe7d2', 18);
        break;
      }
      default: {
        // Each strike is aimed at where the monster is *when it is called*, not
        // where it was when the volley began — moving keeps you ahead of it.
        const cfg = MARTYR_ABILITIES.ascension;
        for (let i = 0; i < cfg.strikes; i++) {
          world.scheduleDelayed?.(i * cfg.staggerSeconds, (w) => {
            if (!this.alive) return;
            const tx = w.monster.x + (w.rng.next() - 0.5) * 2 * cfg.scatter;
            const ty = w.monster.y + (w.rng.next() - 0.5) * 2 * cfg.scatter;
            w.particles.ring(tx, ty, '#ffe9a8', cfg.radius, cfg.telegraphSeconds, true);
            w.scheduleDelayed?.(cfg.telegraphSeconds, (w2) => {
              w2.explode(
                tx,
                ty,
                cfg.radius,
                [{ type: 'holy', amount: cfg.damage * power }],
                t('effect.ascension'),
                { color: '#ffe9a8', hurtsBuildings: false, shake: cfg.shake },
              );
            });
          });
        }
        world.texts.add(this.x, this.y - 40, t('text.ascension'), '#ffe9a8', 18);
        break;
      }
    }
  }

  /**
   * Toll, Bell Drop, Escort — see `BELLRINGER_ABILITIES`. A slow brute whose
   * whole kit runs on a beat: learn the rhythm and he is a wall of armour,
   * miss it and every ability lands at once.
   */
  private castBellringer(world: World): void {
    const monster = world.monster;
    const angle = Math.atan2(monster.y - this.y, monster.x - this.x);
    const power = this.damageScale;

    switch (this.specialIndex) {
      case 0: {
        const cfg = BELLRINGER_ABILITIES.toll;
        const ring = (w: World, phase: number): void => {
          for (let i = 0; i < cfg.count; i++) {
            const a = ((i + phase) / cfg.count) * TAU;
            w.spawnProjectile({
              x: this.x + Math.cos(a) * cfg.spawnRadius,
              y: this.y + Math.sin(a) * cfg.spawnRadius,
              angle: a,
              speed: cfg.speed,
              packets: [{ type: 'physical', amount: cfg.damage * power }],
              faction: 'human',
              sourceLabel: t('effect.toll'),
              radius: cfg.projectileRadius,
              range: cfg.range,
              color: '#b08d57',
              glow: '#ffe2a8',
              shape: 'orb',
              owner: this,
              knockback: cfg.knockback,
              ignoresWalls: true,
            });
          }
          w.particles.ring(this.x, this.y, '#b08d57', 90, 0.5);
          w.camera.shake(cfg.shake);
        };
        ring(world, 0);
        world.scheduleDelayed?.(cfg.beatSeconds, (w) => {
          if (this.alive) ring(w, 0.5);
        });
        world.texts.add(this.x, this.y - 40, t('text.toll'), '#e8c98a', 18);
        break;
      }
      case 1: {
        // A line of bells across the monster, perpendicular to the boss, so the
        // way out is toward or away from him — never sideways.
        const cfg = BELLRINGER_ABILITIES.bellDrop;
        const across = angle + Math.PI / 2;
        world.sound.enemyWindup(this, cfg.telegraphSeconds);
        for (let i = 0; i < cfg.count; i++) {
          const along = (i - (cfg.count - 1) / 2) * cfg.spacing;
          const tx = monster.x + Math.cos(across) * along;
          const ty = monster.y + Math.sin(across) * along;
          world.particles.ring(tx, ty, '#b08d57', cfg.radius, cfg.telegraphSeconds, true);
          world.scheduleDelayed?.(cfg.telegraphSeconds, (w) => {
            if (!this.alive) return;
            w.explode(
              tx,
              ty,
              cfg.radius,
              [{ type: 'physical', amount: cfg.damage * power }],
              t('effect.bellDrop'),
              { color: '#b08d57', knockback: cfg.knockback, shake: cfg.shake },
            );
          });
        }
        break;
      }
      default: {
        const cfg = BELLRINGER_ABILITIES.escort;
        for (let i = 0; i < cfg.count; i++) {
          const a = angle + Math.PI + (i - (cfg.count - 1) / 2) * cfg.angleSpread;
          world.spawnHuman?.('paladin', this.x + Math.cos(a) * cfg.spawnRadius, this.y + Math.sin(a) * cfg.spawnRadius, this.tier);
        }
        world.texts.add(this.x, this.y - 40, t('text.bellEscort'), '#d4af37', 18);
        break;
      }
    }
  }

  // ---- attack pipeline -----------------------------------------------------

  private beginAttack(world: World): void {
    // The audio telegraph matters as much as the visual arc: it is what lets you
    // react to a swing coming from off-screen.
    world.sound.enemyWindup(this, this.archetype.windup);
    this.state = 'windup';
    this.stateTimer = this.archetype.windup;
    this.windupProgress = 0;
    this.attackCooldown = this.archetype.attackCooldown;
    this.timeSinceAttack = 0;
    this.charging = 0;
  }

  private advanceAttack(dt: number, world: World, distance: number): void {
    if (this.state === 'stunned') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) this.state = 'approach';
      return;
    }

    if (this.state === 'windup') {
      this.stateTimer -= dt;
      this.windupProgress = 1 - clamp(this.stateTimer / Math.max(0.01, this.archetype.windup), 0, 1);
      if (this.stateTimer <= 0) {
        this.releaseAttack(world, distance);
        this.state = 'recover';
        this.stateTimer = this.archetype.recover;
      }
      return;
    }

    if (this.state === 'recover') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) this.state = 'approach';
    }
  }

  private releaseAttack(world: World, distance: number): void {
    const a = this.archetype;
    const monster = world.monster;
    const scale = this.damageScale * this.statuses.outputMultiplier();
    const packets = a.damage.map((p) => ({ type: p.type, amount: p.amount * scale }));
    const angle = Math.atan2(monster.y - this.y, monster.x - this.x);

    if (a.role === 'ranged' || a.role === 'support' || a.role === 'turret' || a.role === 'boss') {
      const isCatapult = a.id === 'catapult';
      const shape = a.id === 'crossbowman' ? 'bolt' : a.id === 'ballista' ? 'bolt' : a.id === 'archer' ? 'arrow' : isCatapult ? 'rock' : 'orb';
      const speed = a.id === 'ballista' ? 700 : a.id === 'crossbowman' ? 620 : isCatapult ? 210 : 430;

      world.spawnProjectile({
        x: this.x + Math.cos(angle) * (this.radius + 6),
        y: this.y + Math.sin(angle) * (this.radius + 6),
        angle,
        speed,
        // A catapult's shell carries no damage of its own — the whole hit is the
        // blast `onExpire` triggers on landing, so a near-miss still splashes
        // instead of every stray shot doing nothing.
        packets: isCatapult ? [] : packets,
        faction: 'human',
        sourceLabel: a.name,
        radius: isCatapult ? 12 : a.id === 'ballista' ? 8 : 5,
        range: a.attackRange + 120,
        color: isCatapult ? '#6f665a' : a.role === 'support' || a.role === 'boss' ? '#ffe9a8' : '#d8cbb0',
        glow: isCatapult ? '#ff9a4a' : a.role === 'support' || a.role === 'boss' ? '#fffdf0' : '#fff6e0',
        shape,
        statuses: isCatapult ? undefined : a.onHitStatuses,
        owner: this,
        knockback: isCatapult ? 0 : 30,
        onExpire: isCatapult
          ? (w, proj) => {
              w.explodeOnMonster(proj.x, proj.y, CATAPULT_BLAST_RADIUS, packets, a.name, {
                knockback: 160,
                color: '#ff9a4a',
                statuses: a.onHitStatuses,
              });
            }
          : undefined,
      });

      world.sound.enemyShot(this);
      world.particles.emit({
        count: 3,
        x: this.x,
        y: this.y,
        color: '#cfc6ad',
        shape: 'spark',
        speed: [40, 110],
        size: [1, 2],
        life: [0.1, 0.25],
        angle,
        spread: 0.4,
      });
      return;
    }

    // Melee: an arc sweep in front of the attacker. The player can sidestep out of
    // the swing during the wind-up, so the cone check happens at release time.
    if (distance > a.attackRange * 1.5) return;
    if (Math.abs(angleDelta(this.facing, angle)) > 1.1) return;

    monster.takeDamage(
      {
        packets,
        sourceLabel: a.name,
        kind: 'attack',
        knockback: 90,
        dirX: Math.cos(angle),
        dirY: Math.sin(angle),
        dodgeable: true,
      },
      world,
      this,
    );

    for (const status of a.onHitStatuses ?? []) monster.statuses.apply(status);
    world.sound.enemyMelee(this);

    world.particles.emit({
      count: 6,
      x: this.x + Math.cos(angle) * a.attackRange * 0.7,
      y: this.y + Math.sin(angle) * a.attackRange * 0.7,
      color: a.accent,
      shape: 'spark',
      speed: [80, 200],
      size: [1.5, 3],
      life: [0.12, 0.3],
      angle,
      spread: 0.8,
    });
  }

  // ---- movement ------------------------------------------------------------

  /**
   * How close a melee unit tries to get. Never less than the two bodies touching,
   * and never more than its actual reach, so short-reach units still connect.
   */
  private standoffDistance(monsterRadius: number): number {
    const touching = monsterRadius + this.radius + 4;
    return Math.max(touching, this.archetype.attackRange * 0.82);
  }

  private wanderAngle(): number {
    return Math.atan2(this.wanderY - this.y, this.wanderX - this.x);
  }

  /**
   * Push vector away from the nearest arena wall(s), zero once comfortably clear
   * of all of them. Two components can both be nonzero at once — that's what
   * turns a corner into a diagonal push rather than one that only ever cancels
   * a single wall and slides the unit into the next one over.
   */
  private wallAvoidance(world: World): { x: number; y: number } {
    const b = world.bounds;
    const inset = world.wallInset;
    const margin = FLEE_WALL_AVOID_MARGIN;

    const left = this.x - (b.x + inset);
    const right = b.x + b.w - inset - this.x;
    const top = this.y - (b.y + inset);
    const bottom = b.y + b.h - inset - this.y;

    let x = 0;
    let y = 0;
    if (left < margin) x += (margin - left) / margin;
    if (right < margin) x -= (margin - right) / margin;
    if (top < margin) y += (margin - top) / margin;
    if (bottom < margin) y -= (margin - bottom) / margin;
    return { x, y };
  }

  private wander(dt: number, world: World): void {
    this.wanderTimer -= dt;
    if (this.wanderTimer <= 0 || dist2(this.x, this.y, this.wanderX, this.wanderY) < 400) {
      this.wanderTimer = world.rng.range(1.5, 4);
      const angle = world.rng.next() * TAU;
      const radius = world.rng.range(40, 150);
      this.wanderX = this.x + Math.cos(angle) * radius;
      this.wanderY = this.y + Math.sin(angle) * radius;
    }
    this.moveToward(this.wanderAngle(), dt, 0.35);
  }

  /**
   * `speedOverride` exists for a turret whose platform just fell — its
   * archetype's own `speed` is 0 (it was never meant to walk while mounted),
   * so `grounded` movement borrows a stand-in speed instead of the base stat.
   */
  private moveToward(angle: number, dt: number, speedScale: number, speedOverride?: number): void {
    const baseSpeed = speedOverride ?? this.archetype.speed;
    if (baseSpeed <= 0) return;

    // Walking straight into a wall face produces zero net movement forever, because
    // the collision solver just pushes back along the same axis. When that happens,
    // slide sideways for a beat so the unit rounds the corner.
    if (this.avoidTimer > 0) {
      this.avoidTimer -= dt;
      angle += (Math.PI / 2) * this.avoidDir;
    }

    const crowdScale = this.crowd && this.routTimer === null && this.messengerTarget === null ? CARNAGE.crowdSpeedScale : 1;
    const target = baseSpeed * speedScale * crowdScale * this.statuses.moveMultiplier();
    const accel = 900;
    this.vx = damp(this.vx, Math.cos(angle) * target, accel / Math.max(60, target), dt);
    this.vy = damp(this.vy, Math.sin(angle) * target, accel / Math.max(60, target), dt);
    this.facing = damp(this.facing, angle, 9, dt);
    this.stride += Math.hypot(this.vx, this.vy) * dt * 0.06;
  }

  private decelerate(dt: number, rate = 8): void {
    this.vx = damp(this.vx, 0, rate, dt);
    this.vy = damp(this.vy, 0, rate, dt);
  }

  private integrate(dt: number, world: World): void {
    const startX = this.x;
    const startY = this.y;

    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // Soft separation so units form a crowd rather than a single stacked blob.
    let pushX = 0;
    let pushY = 0;
    const neighbors = world.acquireHumanBuffer();
    world.humansInRadiusInto(this.x, this.y, this.radius * 2.4, neighbors);
    for (const other of neighbors) {
      if (other === this || !other.alive) continue;
      const dx = this.x - other.x;
      const dy = this.y - other.y;
      const d = Math.hypot(dx, dy);
      const minDist = this.radius + other.radius;
      if (d > 1e-3 && d < minDist) {
        const overlap = (minDist - d) / minDist;
        pushX += (dx / d) * overlap;
        pushY += (dy / d) * overlap;
      }
    }
    world.releaseHumanBuffer(neighbors);
    this.x += pushX * 120 * dt;
    this.y += pushY * 120 * dt;

    // Hard separation from the monster. Soft steering alone lets a shoving crowd
    // squeeze bodies inside the player's silhouette; this is a positional clamp,
    // so nothing ever overlaps the hero no matter how many units press in.
    const monster = world.monster;
    if (monster.alive) {
      const dx = this.x - monster.x;
      const dy = this.y - monster.y;
      const d = Math.hypot(dx, dy);
      const minDist = monster.radius + this.radius;
      if (d < minDist) {
        // Degenerate case: exactly co-located. Pick a deterministic direction.
        const nx = d > 1e-3 ? dx / d : this.side;
        const ny = d > 1e-3 ? dy / d : 0;
        this.x = monster.x + nx * minDist;
        this.y = monster.y + ny * minDist;
        // Kill inward momentum so the unit doesn't grind against the boundary.
        const inward = this.vx * nx + this.vy * ny;
        if (inward < 0) {
          this.vx -= nx * inward;
          this.vy -= ny * inward;
        }
      }
    }

    world.collideWithWorld(this);

    // Compare intended travel against what actually happened.
    const wanted = Math.hypot(this.vx, this.vy) * dt;
    if (wanted > 0.4) {
      const actual = Math.hypot(this.x - startX, this.y - startY);
      if (actual < wanted * 0.3) {
        this.blockedTime += dt;
        if (this.blockedTime > 0.3 && this.avoidTimer <= 0) {
          // Pick a consistent side per unit so a crowd fans around both edges of
          // the same building instead of all queueing at one corner.
          this.avoidDir = this.side;
          this.avoidTimer = 0.9;
          this.blockedTime = 0;
        }
      } else {
        this.blockedTime = Math.max(0, this.blockedTime - dt);
      }
    }
  }

  // ---- rendering -----------------------------------------------------------

  /**
   * How far above the ground a wall-mounted defender's platform sits.
   *
   * Scaled to the tower's own footprint so the unit visually reaches parapet
   * height instead of floating a fixed, tower-size-agnostic amount above the
   * ground next to it — a watchtower and a much taller stronghold shouldn't
   * raise their defender by the same few pixels.
   */
  private wallStandHeight(): number {
    const towerH = this.mountedOn?.rect.h ?? 0;
    return clamp(towerH * 0.45, 22, 60);
  }

  override draw(ctx: CanvasRenderingContext2D, world: World): void {
    ctx.save();
    ctx.translate(this.x, this.y);

    // A mounted defender's actual (x, y) still sits just outside the tower's own
    // solid rect — placed there by `placeOnWall` so the tower can never occlude its
    // own defender's line of fire. Purely for drawing, pull the whole figure — shadow
    // included, so it still reads as ground contact rather than a disconnected blob —
    // sideways onto the tower's centre first; the shadow marks the platform, not the
    // grass beside it.
    if (this.mountedOn?.alive) {
      const towerCx = this.mountedOn.rect.x + this.mountedOn.rect.w / 2;
      ctx.translate(towerCx - this.x, 0);
    }

    this.drawBody(ctx, this.mountedOn?.alive ? this.wallStandHeight() : 0);
    ctx.restore();

    this.drawOverlays(ctx, world);
  }

  /**
   * A still, slowly-breathing figure at the current origin, for the bestiary: the
   * same procedural body the arena draws, so a portrait can never drift from what
   * the player actually fights.
   */
  drawPortrait(ctx: CanvasRenderingContext2D, time: number): void {
    this.stride = time * 1.6;
    this.facing = 0;
    ctx.save();
    this.drawBody(ctx, 0);
    ctx.restore();
  }

  /** Shadow, halo and figure at the current origin, the figure lifted by `lift`. */
  private drawBody(ctx: CanvasRenderingContext2D, lift: number): void {
    const a = this.archetype;
    const bob = Math.sin(this.stride) * 2;
    const lean = Math.cos(this.stride) * 0.08;
    const isBoss = a.role === 'boss';
    const scale = isBoss ? 1.9 : 1;

    // Shadow.
    drawGroundShadow(ctx, 0, this.radius * 0.6, this.radius * 0.95, this.radius * 0.36);

    // The boss gets a halo so it never gets lost in a crowd of its own soldiers.
    if (isBoss) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const halo = ctx.createRadialGradient(0, -this.radius, 0, 0, -this.radius, this.radius * 4);
      halo.addColorStop(0, 'rgba(255,236,170,0.35)');
      halo.addColorStop(0.5, 'rgba(212,175,55,0.14)');
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, -this.radius, this.radius * 4, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // Then lift the figure itself up to parapet height, same as before — the shadow
    // stays behind at platform level so the height still reads.
    if (lift > 0) ctx.translate(0, -lift);

    ctx.translate(0, bob - this.radius * 0.4);
    ctx.rotate(lean);
    ctx.scale(scale, scale);

    const flash = this.hitFlash;
    const tint = this.statuses.tint();
    const mounted = a.id === 'rider' || a.id === 'khagan' || a.id === 'catapult';

    if (mounted) {
      if (a.id === 'catapult') this.drawCatapultBase(ctx);
      else this.drawMount(ctx);
    } else {
      // Legs: two simple strokes swinging out of phase.
      const legSwing = Math.sin(this.stride * 2) * this.radius * 0.55;
      ctx.strokeStyle = '#3b3128';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-2, this.radius * 0.2);
      ctx.lineTo(-2 + legSwing, this.radius * 1.05);
      ctx.moveTo(2, this.radius * 0.2);
      ctx.lineTo(2 - legSwing, this.radius * 1.05);
      ctx.stroke();
    }

    // A cloak trails behind a ranged defender or a boss — drawn under the torso
    // so only its fringe shows, same idiom as a robe hem or a set of pauldrons
    // below: silhouette reads by role at a glance, not just by tunic colour.
    if (!mounted && (a.role === 'ranged' || isBoss)) this.drawCloak(ctx, isBoss);

    // Torso, gradient-shaded instead of a flat fill so the figure has some
    // roundness even at this size.
    const torsoGrad = ctx.createRadialGradient(
      -this.radius * 0.25, -this.radius * 0.3, this.radius * 0.1,
      0, 0, this.radius * 1.1,
    );
    torsoGrad.addColorStop(0, shade(a.tunic, 0.2));
    torsoGrad.addColorStop(0.6, a.tunic);
    torsoGrad.addColorStop(1, shade(a.tunic, -0.3));
    ctx.fillStyle = torsoGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, this.radius * 0.72, this.radius * 0.95, 0, 0, TAU);
    ctx.fill();

    // A support's robe hem covers the legwork below the waist; armour plating
    // sits on a melee or turret defender's shoulders instead. Never both — the
    // roles that get one never get the other.
    if (!mounted) {
      if (a.role === 'support') this.drawRobeHem(ctx);
      else if (a.role === 'melee' || a.role === 'turret') this.drawPauldrons(ctx);
    }

    // Armour plate / tabard accent.
    ctx.fillStyle = a.accent;
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.ellipse(0, -this.radius * 0.15, this.radius * 0.45, this.radius * 0.5, 0, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Rim light along the torso's upper-left edge, so it doesn't read as flat
    // against the arena floor the way a plain fill does.
    ctx.strokeStyle = hexAlpha(shade(a.accent, 0.35), 0.4);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, this.radius * 0.72, this.radius * 0.95, 0, 0, TAU);
    ctx.stroke();

    // Head.
    ctx.fillStyle = '#c9a37c';
    ctx.beginPath();
    ctx.arc(0, -this.radius * 1.05, this.radius * 0.44, 0, TAU);
    ctx.fill();

    if (!mounted) this.drawHeadCovering(ctx, isBoss);

    this.drawWeapon(ctx);

    // Damage flash sits on top of everything.
    if (flash > 0) {
      ctx.globalAlpha = flash * 0.85;
      ctx.fillStyle = this.hitFlashColor;
      ctx.beginPath();
      ctx.ellipse(0, -this.radius * 0.2, this.radius * 0.95, this.radius * 1.35, 0, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    if (tint) {
      // A rim rather than a wash: a filled overlay large enough to be legible on a
      // boss ends up hiding the whole figure.
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = tint;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(0, -this.radius * 0.2, this.radius * 0.85, this.radius * 1.25, 0, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = tint;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  /** A horse under a Rider or the Khagan, drawn in place of walking legs. */
  private drawMount(ctx: CanvasRenderingContext2D): void {
    const r = this.radius;

    // Four legs, cantering in diagonal pairs.
    ctx.strokeStyle = '#3b3128';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [ox, phase] of [
      [-r * 0.75, 0],
      [-r * 0.35, Math.PI],
      [r * 0.35, 0],
      [r * 0.75, Math.PI],
    ] as const) {
      const swing = Math.sin(this.stride * 2.4 + phase) * r * 0.4;
      ctx.moveTo(ox, r * 0.35);
      ctx.lineTo(ox + swing * 0.3, r * 1.15);
    }
    ctx.stroke();

    // A low, elongated barrel for the body.
    ctx.fillStyle = '#5c4a36';
    ctx.beginPath();
    ctx.ellipse(0, r * 0.25, r * 1.15, r * 0.55, 0, 0, TAU);
    ctx.fill();

    // Neck and head, reaching toward whatever the rider is facing.
    ctx.save();
    ctx.rotate(this.facing);
    ctx.fillStyle = '#4a3a2a';
    ctx.beginPath();
    ctx.ellipse(r * 1.1, -r * 0.05, r * 0.55, r * 0.28, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Tail, trailing behind.
    ctx.strokeStyle = '#3b2e22';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-r * 1.1, r * 0.1);
    ctx.lineTo(-r * 1.4, r * 0.6 + Math.sin(this.stride) * 3);
    ctx.stroke();
  }

  /**
   * The catapult's wheeled carriage, drawn in place of legs the same way
   * `drawMount` replaces them with a horse — the machine, not the operator
   * standing at it, is what has to read as "catapult" at a glance. The
   * throwing arm lives here rather than in `drawWeapon` so the one silhouette
   * (carriage, wheels and arm together) tells the whole story, and its swing
   * still telegraphs the shot the same way every other weapon's does.
   */
  private drawCatapultBase(ctx: CanvasRenderingContext2D): void {
    const r = this.radius;

    // Wheels sit low and wide, clear of the torso ellipse drawn over this (see
    // `draw()`) — the outer rim is the lighter tone so it still reads against a
    // dark arena floor instead of the operator's silhouette swallowing it.
    for (const side of [-1, 1] as const) {
      ctx.fillStyle = '#8a6a42';
      ctx.beginPath();
      ctx.arc(side * r * 1.05, r * 1.2, r * 0.62, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#241d16';
      ctx.beginPath();
      ctx.arc(side * r * 1.05, r * 1.2, r * 0.26, 0, TAU);
      ctx.fill();
    }

    // A low wooden hopper between the wheels, for the arm to pivot on.
    ctx.fillStyle = '#6b4f30';
    ctx.beginPath();
    ctx.moveTo(-r * 1.3, r * 1.35);
    ctx.lineTo(r * 1.3, r * 1.35);
    ctx.lineTo(r * 0.55, r * 0.4);
    ctx.lineTo(-r * 0.55, r * 0.4);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#2e2114';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Throwing arm: a dark counterweight at the short end, a rock cradled in a
    // pale sling at the long one — the same rock colour the projectile itself
    // uses, so the silhouette telegraphs "about to launch a rock" even before
    // the wind-up starts. Swings up through the wind-up exactly like a hand
    // weapon would, so the telegraph reads the same way at a glance, and its far
    // end travels well outside the torso drawn over this at (0,0).
    const swing = this.state === 'windup' ? -1.4 + this.windupProgress * 2.0 : -0.6;
    ctx.save();
    ctx.rotate(this.facing);
    ctx.translate(0, -r * 0.25);
    ctx.rotate(swing);
    ctx.strokeStyle = '#4a3620';
    ctx.lineWidth = r * 0.3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.75, 0);
    ctx.lineTo(r * 2.1, 0);
    ctx.stroke();
    ctx.fillStyle = '#241d16';
    ctx.beginPath();
    ctx.arc(-r * 0.75, 0, r * 0.4, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#6f665a';
    ctx.beginPath();
    ctx.arc(r * 2.1, 0, r * 0.44, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  /**
   * A fan of accent-coloured cloth trailing down from the shoulders, drawn
   * before the torso so only its fringe peeks past — a ranged defender's
   * light cloak, or a boss's grander one.
   */
  private drawCloak(ctx: CanvasRenderingContext2D, big: boolean): void {
    const a = this.archetype;
    const reach = big ? 1.9 : 1.3;
    ctx.fillStyle = hexAlpha(a.accent, big ? 0.55 : 0.4);
    ctx.beginPath();
    ctx.moveTo(-this.radius * 0.6, -this.radius * 0.3);
    ctx.lineTo(this.radius * 0.6, -this.radius * 0.3);
    ctx.lineTo(0, this.radius * reach);
    ctx.closePath();
    ctx.fill();
  }

  /** A support's robe, wide at the hem, covering most of the legwork below it. */
  private drawRobeHem(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = shade(this.archetype.tunic, -0.12);
    ctx.beginPath();
    ctx.moveTo(-this.radius * 0.5, -this.radius * 0.1);
    ctx.lineTo(this.radius * 0.5, -this.radius * 0.1);
    ctx.lineTo(this.radius * 0.85, this.radius * 1.15);
    ctx.lineTo(-this.radius * 0.85, this.radius * 1.15);
    ctx.closePath();
    ctx.fill();
  }

  /** Two shoulder plates for a melee or turret defender's armour. */
  private drawPauldrons(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = shade(this.archetype.accent, -0.1);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(side * this.radius * 0.62, -this.radius * 0.35, this.radius * 0.26, 0, TAU);
      ctx.fill();
    }
  }

  /**
   * Helm, hood or crown, by role — a bare head otherwise (ranged defenders and
   * civilians). Bosses always get the crown regardless of their own role's
   * usual covering, so the run's five finales all read as royalty first.
   */
  private drawHeadCovering(ctx: CanvasRenderingContext2D, isBoss: boolean): void {
    const a = this.archetype;
    const hy = -this.radius * 1.05;
    const hr = this.radius * 0.44;

    if (isBoss) {
      ctx.fillStyle = shade(a.accent, 0.2);
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(i * hr * 0.6 - hr * 0.14, hy - hr * 0.5);
        ctx.lineTo(i * hr * 0.6 + hr * 0.14, hy - hr * 0.5);
        ctx.lineTo(i * hr * 0.6, hy - hr * 1.15);
        ctx.closePath();
        ctx.fill();
      }
      return;
    }

    if (a.role === 'melee' || a.role === 'turret') {
      ctx.fillStyle = shade(a.accent, -0.05);
      ctx.beginPath();
      ctx.arc(0, hy, hr * 1.05, Math.PI, TAU);
      ctx.closePath();
      ctx.fill();
      return;
    }

    if (a.role === 'support') {
      ctx.fillStyle = shade(a.tunic, -0.25);
      ctx.beginPath();
      ctx.arc(0, hy + hr * 0.15, hr * 1.2, Math.PI * 0.05, Math.PI * 0.95, false);
      ctx.closePath();
      ctx.fill();
    }
  }

  private drawWeapon(ctx: CanvasRenderingContext2D): void {
    const a = this.archetype;
    // The weapon swings forward through the wind-up, so the telegraph is readable.
    const swing = this.state === 'windup' ? -0.9 + this.windupProgress * 1.7 : 0;

    ctx.save();
    ctx.rotate(this.facing + swing);
    ctx.translate(this.radius * 0.6, 0);

    switch (a.id) {
      case 'spearman':
        this.drawSpear(ctx);
        break;
      case 'archer':
        this.drawBow(ctx);
        break;
      case 'crossbowman':
      case 'ballista':
      case 'siegeEngine':
        this.drawCrossbow(ctx);
        break;
      case 'catapult':
        // No separate hand weapon — the throwing arm is the machine drawn by
        // `drawCatapultBase` in place of legs, not a prop the operator holds.
        break;
      case 'rider':
        this.drawLance(ctx);
        break;
      case 'torchbearer':
        this.drawTorch(ctx);
        break;
      case 'priest':
      case 'inquisitor':
      case 'exorcist':
        this.drawHolySymbol(ctx);
        break;
      case 'warlord':
        this.drawMaul(ctx);
        break;
      case 'pyromancer':
        this.drawFireBrand(ctx);
        break;
      case 'knight':
      case 'paladin':
        this.drawSwordAndShield(ctx);
        break;
      case 'khagan':
        this.drawSabre(ctx);
        break;
      case 'militia':
        this.drawClub(ctx);
        break;
      case 'flagellant':
        this.drawFlail(ctx);
        break;
      case 'anchorite':
        this.drawStaff(ctx);
        break;
      case 'martyr':
        this.drawHolySymbol(ctx);
        this.drawBleedingHalo(ctx);
        break;
      case 'bellringer':
        this.drawBellHammer(ctx);
        break;
      default:
        // Plain civilians carry nothing worth drawing.
        break;
    }

    ctx.restore();
  }

  private drawSpear(ctx: CanvasRenderingContext2D): void {
    ctx.strokeStyle = '#6b5334';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-6, 0);
    ctx.lineTo(this.radius * 2.6, 0);
    ctx.stroke();
    ctx.fillStyle = this.archetype.accent;
    ctx.beginPath();
    ctx.moveTo(this.radius * 2.6, 0);
    ctx.lineTo(this.radius * 2.1, -3.5);
    ctx.lineTo(this.radius * 2.1, 3.5);
    ctx.closePath();
    ctx.fill();
  }

  private drawBow(ctx: CanvasRenderingContext2D): void {
    ctx.strokeStyle = '#6b5334';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(2, 0, this.radius * 0.85, -1.2, 1.2);
    ctx.stroke();
  }

  /** Shared by every archetype that fires a bolt: crossbowman, ballista, siege engine. */
  private drawCrossbow(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = '#5c4c38';
    ctx.fillRect(-2, -2, this.radius * 1.6, 4);
    ctx.fillRect(this.radius * 0.5, -this.radius * 0.7, 3, this.radius * 1.4);
  }

  /** A lance, held level rather than swept in an arc — a charge doesn't wind up. */
  private drawLance(ctx: CanvasRenderingContext2D): void {
    ctx.strokeStyle = '#6b5334';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(this.radius * 2.8, 0);
    ctx.stroke();
    ctx.fillStyle = this.archetype.accent;
    ctx.beginPath();
    ctx.arc(this.radius * 2.8, 0, 3, 0, TAU);
    ctx.fill();
  }

  private drawTorch(ctx: CanvasRenderingContext2D): void {
    ctx.strokeStyle = '#5b4229';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(this.radius * 1.1, 0);
    ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    const flame = ctx.createRadialGradient(this.radius * 1.2, 0, 0, this.radius * 1.2, 0, 9);
    flame.addColorStop(0, '#fff0b0');
    flame.addColorStop(0.4, '#ff9a3c');
    flame.addColorStop(1, 'rgba(255,120,40,0)');
    ctx.fillStyle = flame;
    ctx.beginPath();
    ctx.arc(this.radius * 1.2, 0, 9, 0, TAU);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }

  /** Shared by priest and inquisitor. */
  private drawHolySymbol(ctx: CanvasRenderingContext2D): void {
    ctx.strokeStyle = this.archetype.accent;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, -this.radius * 0.4);
    ctx.lineTo(0, this.radius * 1.2);
    ctx.moveTo(-4, this.radius * 0.1);
    ctx.lineTo(4, this.radius * 0.1);
    ctx.stroke();
  }

  /** A two-handed maul: a long haft with a heavy head. */
  private drawMaul(ctx: CanvasRenderingContext2D): void {
    ctx.strokeStyle = '#4a3a2c';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.lineTo(this.radius * 1.9, 0);
    ctx.stroke();
    ctx.fillStyle = this.archetype.accent;
    ctx.fillRect(this.radius * 1.7, -7, 12, 14);
  }

  /** A burning brand held out front. */
  private drawFireBrand(ctx: CanvasRenderingContext2D): void {
    ctx.strokeStyle = '#3a2a1e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-6, 0);
    ctx.lineTo(this.radius * 1.4, 0);
    ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    const fire = ctx.createRadialGradient(this.radius * 1.6, 0, 0, this.radius * 1.6, 0, 16);
    fire.addColorStop(0, '#fff0b0');
    fire.addColorStop(0.4, '#ff7b31');
    fire.addColorStop(1, 'rgba(255,120,40,0)');
    ctx.fillStyle = fire;
    ctx.beginPath();
    ctx.arc(this.radius * 1.6, 0, 16, 0, TAU);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }

  private drawSwordAndShield(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = this.archetype.accent;
    ctx.fillRect(-2, -2.5, this.radius * 1.7, 5);
    // Shield on the off hand.
    ctx.rotate(-1.6);
    ctx.fillStyle = '#8d939e';
    ctx.beginPath();
    ctx.ellipse(this.radius * 0.5, 0, this.radius * 0.4, this.radius * 0.75, 0, 0, TAU);
    ctx.fill();
  }

  /** A curved sabre, held forward. */
  private drawSabre(ctx: CanvasRenderingContext2D): void {
    ctx.strokeStyle = this.archetype.accent;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-6, 2);
    ctx.quadraticCurveTo(this.radius * 1.2, -6, this.radius * 2.1, 0);
    ctx.stroke();
  }

  private drawClub(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = '#b4a583';
    ctx.fillRect(-2, -2, this.radius * 1.3, 4);
  }

  /** A flagellant's own instrument: a short haft, a chain, a spiked ball. */
  private drawFlail(ctx: CanvasRenderingContext2D): void {
    const ballX = this.radius * 1.3;
    const ballY = this.radius * 0.4;
    ctx.strokeStyle = '#4a3a2c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.lineTo(ballX, ballY);
    ctx.stroke();

    ctx.fillStyle = '#6b6b6b';
    ctx.beginPath();
    ctx.arc(ballX, ballY, 4, 0, TAU);
    ctx.fill();

    ctx.strokeStyle = '#3a3a3a';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * TAU;
      ctx.beginPath();
      ctx.moveTo(ballX + Math.cos(ang) * 4, ballY + Math.sin(ang) * 4);
      ctx.lineTo(ballX + Math.cos(ang) * 7, ballY + Math.sin(ang) * 7);
      ctx.stroke();
    }
  }

  /** The Anchorite's staff: a plain haft topped with a steady holy glow. */
  private drawStaff(ctx: CanvasRenderingContext2D): void {
    const headX = this.radius * 1.6;
    const headY = -this.radius * 0.4;
    ctx.strokeStyle = '#3a2a1e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-8, 4);
    ctx.lineTo(headX, headY);
    ctx.stroke();

    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(headX, headY, 0, headX, headY, 14);
    glow.addColorStop(0, '#fff6d0');
    glow.addColorStop(0.5, this.archetype.accent);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(headX, headY, 14, 0, TAU);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }

  /** The Martyr's mark: a thin crown of red light over her symbol. */
  private drawBleedingHalo(ctx: CanvasRenderingContext2D): void {
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = hexAlpha(this.archetype.accent, 0.8);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-this.radius * 0.2, 0, this.radius * 0.95, -2.4, 2.4);
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }

  /** A long haft with a bronze bell for a head — he rings it, and hits with it. */
  private drawBellHammer(ctx: CanvasRenderingContext2D): void {
    const headX = this.radius * 1.75;
    ctx.strokeStyle = '#3a2a1e';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.lineTo(headX, 0);
    ctx.stroke();

    // Bell: a rounded crown on the haft, a waist, then a flared lip facing out —
    // and the clapper hanging just past the mouth.
    const mouth = headX + 17;
    ctx.fillStyle = this.archetype.accent;
    ctx.strokeStyle = shade(this.archetype.accent, -0.4);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(headX + 2, -6);
    ctx.quadraticCurveTo(headX + 10, -6, mouth - 2, -11);
    ctx.lineTo(mouth, -12);
    ctx.lineTo(mouth, 12);
    ctx.lineTo(mouth - 2, 11);
    ctx.quadraticCurveTo(headX + 10, 6, headX + 2, 6);
    ctx.arc(headX + 2, 0, 6, Math.PI / 2, Math.PI * 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = shade(this.archetype.accent, 0.3);
    ctx.fillRect(headX + 4, -5, 3, 3);
    ctx.fillStyle = shade(this.archetype.accent, -0.5);
    ctx.beginPath();
    ctx.arc(mouth + 2, 0, 2.5, 0, TAU);
    ctx.fill();
  }

  /**
   * Possessed: hunt the nearest of his own and cut him down with his own weapon,
   * until whatever is wearing him lets go — then he falls, and the kill is the
   * monster's.
   */
  private updatePossessed(dt: number, world: World): void {
    if (!this.voiced) this.voiced = this.bark(world, 'possessed');
    this.possessed -= dt;
    if (this.possessed <= 0) {
      this.possessed = 0;
      this.untargetable = false;
      world.particles.emit({
        count: 14,
        x: this.x,
        y: this.y - 6,
        color: '#b78cff',
        shape: 'smoke',
        speed: [20, 90],
        size: [4, 9],
        life: [0.4, 0.9],
        gravity: -60,
      });
      this.takeDamage(
        {
          packets: [{ type: 'true', amount: this.hp + 1 }],
          sourceLabel: t('effect.possessed'),
          kind: 'execute',
          dodgeable: false,
        },
        world,
        world.monster,
      );
      return;
    }
    if (this.statuses.isIncapacitated()) {
      this.decelerate(dt);
      this.integrate(dt, world);
      return;
    }
    if (this.possessedCooldown > 0) this.possessedCooldown -= dt;
    const current = this.possessedTarget;
    if (!current || !current.alive || current.untargetable) {
      this.possessedTarget = world.nearestHuman(this.x, this.y, POSSESSION_TUNING.seekRange, false, this);
    }
    const target = this.possessedTarget;
    if (!target) {
      this.decelerate(dt);
      this.integrate(dt, world);
      return;
    }
    const dx = target.x - this.x;
    const dy = target.y - this.y;
    const reach = this.radius + target.radius + 6;
    this.facing = Math.atan2(dy, dx);
    if (Math.hypot(dx, dy) > reach) {
      this.state = 'approach';
      this.moveToward(this.facing, dt, POSSESSION_TUNING.speedMult);
    } else {
      this.decelerate(dt);
      if (this.possessedCooldown <= 0) {
        this.possessedCooldown = POSSESSION_TUNING.attackCooldown;
        let amount = 0;
        for (const packet of this.archetype.damage) amount += packet.amount;
        target.takeDamage(
          {
            packets: [{ type: 'physical', amount: amount * this.damageScale * POSSESSION_TUNING.damageMult }],
            sourceLabel: t('effect.possessed'),
            kind: 'attack',
            knockback: 90,
            dirX: dx,
            dirY: dy,
            dodgeable: false,
          },
          world,
          world.monster,
        );
        target.witnessDeath(1);
      }
    }
    this.integrate(dt, world);
  }

  private drawOverlays(ctx: CanvasRenderingContext2D, world: World): void {
    const a = this.archetype;
    if (this.possessed > 0) {
      // A violet halo and a flicker: readable at a glance as "his, not theirs".
      const pulse = 0.6 + Math.sin(world.time * 10 + this.side) * 0.25;
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = '#b78cff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.radius + 6, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#d9c4ff';
      ctx.fillRect(this.x + Math.cos(this.facing) * 4 - 3, this.y - this.radius - 1, 2, 2);
      ctx.fillRect(this.x + Math.cos(this.facing) * 4 + 1, this.y - this.radius - 1, 2, 2);
      ctx.restore();
    }
    const isBoss = a.role === 'boss';
    const mounted = this.mountedOn?.alive === true;
    // Matches the same tower-centring `draw()` applies, so overlays track the
    // figure's drawn position rather than its off-to-the-side logical one.
    const mountX = mounted ? this.mountedOn!.rect.x + this.mountedOn!.rect.w / 2 : this.x;
    const mountY = this.y - (mounted ? this.wallStandHeight() : 0);

    // Health bar, only once wounded (or always for the boss).
    if (this.hp < this.maxHp || isBoss) {
      const w = isBoss ? 70 : Math.max(20, this.radius * 2.2);
      const h = isBoss ? 6 : 3;
      const y = -this.radius * (isBoss ? 3.4 : 2.4);

      ctx.save();
      ctx.translate(mountX, mountY);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(-w / 2 - 1, y - 1, w + 2, h + 2);
      ctx.fillStyle = isBoss ? '#c0343c' : '#a8232a';
      ctx.fillRect(-w / 2, y, w * this.healthFraction, h);
      ctx.restore();
    }

    // Wind-up telegraph: a growing arc in the attack direction.
    if (this.state === 'windup') {
      ctx.save();
      ctx.translate(mountX, mountY);
      ctx.rotate(this.facing);
      ctx.globalAlpha = 0.25 + this.windupProgress * 0.5;
      ctx.strokeStyle = a.role === 'support' || isBoss ? '#ffe9a8' : '#ff6b6b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      const reach = Math.min(a.attackRange, 90);
      ctx.arc(0, 0, reach * (0.4 + this.windupProgress * 0.6), -0.6, 0.6);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    // A messenger on the run: a red pennant that pulses, the one thing on screen that
    // says "this one, now".
    if (this.messengerTarget !== null) {
      const pulse = 0.6 + 0.4 * Math.sin(this.age * 10);
      ctx.save();
      ctx.translate(mountX, mountY - this.radius * 3.2);
      ctx.globalAlpha = pulse;
      ctx.fillStyle = '#ff3b3b';
      ctx.beginPath();
      ctx.moveTo(0, -12);
      ctx.lineTo(13, -7);
      ctx.lineTo(0, -2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e8e2d4';
      ctx.fillRect(-1, -13, 2, 15);
      ctx.globalAlpha = 1;
      ctx.restore();
    } else if (this.panic > 0.5 && !isBoss) {
      // Panic marker so the player can read who is about to break and run.
      ctx.save();
      ctx.translate(mountX, mountY - this.radius * 2.9);
      ctx.globalAlpha = clamp((this.panic - 0.5) * 2, 0, 1);
      ctx.fillStyle = '#e8e2d4';
      ctx.font = 'bold 13px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('!', 0, 0);
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    if (this.title) {
      ctx.save();
      ctx.translate(mountX, mountY - this.radius * 4.4);
      ctx.font = 'bold 12px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(this.title, 0, 0);
      ctx.fillStyle = '#ffcf5a';
      ctx.fillText(this.title, 0, 0);
      ctx.restore();
    }

    void world;
  }

  private findWoundedAlly(world: World): Human | null {
    let best: Human | null = null;
    let worstFraction = 0.85;
    const nearby = world.acquireHumanBuffer();
    world.humansInRadiusInto(this.x, this.y, 260, nearby);
    for (const other of nearby) {
      if (other === this || !other.alive) continue;
      const fraction = other.healthFraction;
      if (fraction < worstFraction) {
        worstFraction = fraction;
        best = other;
      }
    }
    world.releaseHumanBuffer(nearby);
    return best;
  }
}
