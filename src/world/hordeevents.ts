import { HORDE_EVENT_CONFIG } from '../balance';
import { clamp, type Rect, type Vec2 } from '../core/math';
import type { RNG } from '../core/rng';
import { Building } from '../entities/building';
import { t } from '../i18n';
import { buildingSize } from './roomgen';
import type { World } from './world';

/**
 * Horde arena events — something to do or dodge between one wave and the next.
 * See `HORDE_EVENT_CONFIG` for what each one is and how it's tuned.
 *
 * One event runs at a time: announced on the HUD for a beat, then live until it
 * resolves, then a fresh delay before the next. The kind never repeats twice in a
 * row. The scheduler is pure (`nextEventKind`, `flankEdge`, ...) so it can be
 * tested without a world; `HordeEvents` is the stateful part `Game` steps.
 */

export type HordeEventKind = 'convoy' | 'bombardment' | 'flank';
export const HORDE_EVENT_KINDS: readonly HordeEventKind[] = ['convoy', 'bombardment', 'flank'];

export type ArenaEdge = 'top' | 'bottom' | 'left' | 'right';

/** Any kind but the one that just ran. */
export function nextEventKind(rng: RNG, last: HordeEventKind | null): HordeEventKind {
  const options = HORDE_EVENT_KINDS.filter((k) => k !== last);
  return rng.pick(options);
}

/** Seconds until the next event, drawn from `intervalSeconds`. */
export function nextEventDelay(rng: RNG): number {
  const [min, max] = HORDE_EVENT_CONFIG.intervalSeconds;
  return rng.range(min, max);
}

/** Which edge of the arena a spawn gate sits on — the nearest one. */
export function edgeOf(point: Vec2, bounds: Rect): ArenaEdge {
  const distances: Array<[ArenaEdge, number]> = [
    ['left', point.x - bounds.x],
    ['right', bounds.x + bounds.w - point.x],
    ['top', point.y - bounds.y],
    ['bottom', bounds.y + bounds.h - point.y],
  ];
  distances.sort((a, b) => a[1] - b[1]);
  return distances[0]![0];
}

/**
 * The edge a flank comes from: the one with gates farthest from the monster on
 * average, so it lands as a column marching in rather than on top of the player.
 */
export function flankEdge(gates: readonly Vec2[], bounds: Rect, monster: Vec2): ArenaEdge | null {
  const byEdge = new Map<ArenaEdge, Vec2[]>();
  for (const gate of gates) {
    const edge = edgeOf(gate, bounds);
    const list = byEdge.get(edge) ?? [];
    list.push(gate);
    byEdge.set(edge, list);
  }
  let best: ArenaEdge | null = null;
  let bestDistance = -1;
  for (const [edge, list] of byEdge) {
    const mean = list.reduce((sum, g) => sum + Math.hypot(g.x - monster.x, g.y - monster.y), 0) / list.length;
    if (mean > bestDistance) {
      bestDistance = mean;
      best = edge;
    }
  }
  return best;
}

/** What `HordeEvents` needs from the run each step. */
export interface HordeEventContext {
  world: World;
  rng: RNG;
  /** The wave tier right now — events scale with it the way waves do. */
  tier: number;
  /** Building health multiplier for the arena, the same one its buildings got. */
  buildingHpScale: number;
  gates: readonly Vec2[];
  /** Land a flank wave at these gates, `sizeScale` times a normal one. */
  spawnFlank: (gates: readonly Vec2[], sizeScale: number) => void;
  /** Pay out a convoy broken in time. */
  rewardConvoy: (souls: number, healFraction: number) => void;
}

/** What the HUD says about the event, if one is announced or running. */
export interface HordeObjective {
  label: string;
  /** True while only announced — the HUD pulses it. */
  incoming: boolean;
}

interface ActiveEvent {
  kind: HordeEventKind;
  /** Counts down the announcement, then counts the event's own clock. */
  timer: number;
  live: boolean;
  carts: Building[];
  volleysLeft: number;
  edge: ArenaEdge | null;
}

export class HordeEvents {
  private untilNext = HORDE_EVENT_CONFIG.firstAtSeconds;
  private last: HordeEventKind | null = null;
  private current: ActiveEvent | null = null;
  /** Events resolved so far, by outcome — for the run's debug snapshot. */
  readonly log: Array<{ kind: HordeEventKind; success: boolean }> = [];

  get active(): HordeEventKind | null {
    return this.current?.kind ?? null;
  }

  /** Dev: drop whatever is running and announce `kind` (or a rolled one) now. */
  forceNext(kind?: HordeEventKind): void {
    this.current = null;
    this.untilNext = 0;
    this.forced = kind ?? null;
  }
  private forced: HordeEventKind | null = null;

  update(dt: number, ctx: HordeEventContext): void {
    if (!this.current) {
      this.untilNext -= dt;
      if (this.untilNext > 0) return;
      const kind = this.forced ?? nextEventKind(ctx.rng, this.last);
      this.forced = null;
      this.current = {
        kind,
        timer: HORDE_EVENT_CONFIG.announceSeconds,
        live: false,
        carts: [],
        volleysLeft: HORDE_EVENT_CONFIG.bombardment.volleys,
        edge: kind === 'flank' ? flankEdge(ctx.gates, ctx.world.bounds, ctx.world.monster) : null,
      };
      ctx.world.sound.enemyWindup(ctx.world.monster, HORDE_EVENT_CONFIG.announceSeconds);
      return;
    }

    const event = this.current;
    if (!event.live) {
      event.timer -= dt;
      if (event.timer > 0) return;
      event.live = true;
      event.timer = 0;
      this.begin(event, ctx);
      // A flank is one moment, not a stretch of time.
      if (event.kind === 'flank') this.finish(event, true, ctx);
      return;
    }

    event.timer += dt;
    if (event.kind === 'convoy') this.stepConvoy(event, ctx);
    else if (event.kind === 'bombardment') this.stepBombardment(event, ctx);
  }

  objective(): HordeObjective | null {
    const event = this.current;
    if (!event) return null;
    if (!event.live) {
      const name =
        event.kind === 'flank' && event.edge ? t('hordeEvent.flank.from', { edge: t(`hordeEvent.edge.${event.edge}`) }) : t(`hordeEvent.${event.kind}.name`);
      return { label: name, incoming: true };
    }
    if (event.kind === 'convoy') {
      const left = event.carts.filter((c) => c.alive).length;
      const time = Math.max(0, Math.ceil(HORDE_EVENT_CONFIG.convoy.timeLimitSeconds - event.timer));
      return { label: t('hordeEvent.convoy.objective', { left, time }), incoming: false };
    }
    return { label: t(`hordeEvent.${event.kind}.name`), incoming: false };
  }

  /** The carts still standing, for the HUD's off-screen markers and the debug snapshot. */
  get convoyCarts(): readonly Building[] {
    return this.current?.kind === 'convoy' ? this.current.carts.filter((c) => c.alive) : [];
  }

  private begin(event: ActiveEvent, ctx: HordeEventContext): void {
    const { world } = ctx;
    if (event.kind === 'convoy') {
      event.carts = placeConvoy(ctx);
      for (const cart of event.carts) {
        world.buildings.push(cart);
        world.particles.ring(cart.x, cart.y, '#e0b35a', 80, 0.8);
      }
      world.markSolidsDirty();
      world.texts.add(world.monster.x, world.monster.y - 60, t('hordeEvent.convoy.start'), '#e0b35a', 20, 1);
      // Nowhere open enough to put them: nothing to chase, so no event.
      if (event.carts.length === 0) this.finish(event, false, ctx);
    } else if (event.kind === 'bombardment') {
      world.texts.add(world.monster.x, world.monster.y - 60, t('hordeEvent.bombardment.start'), '#ff7b31', 20, 1);
      event.timer = HORDE_EVENT_CONFIG.bombardment.volleyGapSeconds; // first volley at once
    } else {
      const gates = event.edge ? ctx.gates.filter((g) => edgeOf(g, world.bounds) === event.edge) : ctx.gates;
      ctx.spawnFlank(gates.length > 0 ? gates : ctx.gates, HORDE_EVENT_CONFIG.flank.sizeMultiplier);
      world.camera.shake(10);
    }
  }

  private stepConvoy(event: ActiveEvent, ctx: HordeEventContext): void {
    const cfg = HORDE_EVENT_CONFIG.convoy;
    if (event.carts.every((c) => !c.alive)) {
      ctx.rewardConvoy(Math.round(cfg.soulsBase + ctx.tier * cfg.soulsPerTier), cfg.healFraction);
      ctx.world.texts.add(ctx.world.monster.x, ctx.world.monster.y - 60, t('hordeEvent.convoy.won'), '#e0b35a', 22, 1);
      this.finish(event, true, ctx);
      return;
    }
    if (event.timer >= cfg.timeLimitSeconds) {
      // The convoy got away: its carts roll off and are gone.
      for (const cart of event.carts) {
        if (!cart.alive) continue;
        cart.alive = false;
        ctx.world.particles.ring(cart.x, cart.y, '#6f5a3e', 60, 0.5);
      }
      ctx.world.markSolidsDirty();
      ctx.world.texts.add(ctx.world.monster.x, ctx.world.monster.y - 60, t('hordeEvent.convoy.lost'), '#a08a6a', 20, 1);
      this.finish(event, false, ctx);
    }
  }

  private stepBombardment(event: ActiveEvent, ctx: HordeEventContext): void {
    const cfg = HORDE_EVENT_CONFIG.bombardment;
    if (event.volleysLeft <= 0) {
      // The last stones are still in the air for one telegraph; let them land first.
      if (event.timer >= cfg.telegraphSeconds) this.finish(event, true, ctx);
      return;
    }
    if (event.timer < cfg.volleyGapSeconds) return;
    event.timer = 0;
    event.volleysLeft--;
    fireVolley(ctx);
  }

  private finish(event: ActiveEvent, success: boolean, ctx: HordeEventContext): void {
    this.log.push({ kind: event.kind, success });
    this.last = event.kind;
    this.current = null;
    this.untilNext = nextEventDelay(ctx.rng);
  }
}

/**
 * Put the convoy's carts on open ground at a reachable distance — far enough that
 * getting there is the challenge, near enough to make it in the time limit.
 */
function placeConvoy(ctx: HordeEventContext): Building[] {
  const { world, rng } = ctx;
  const cfg = HORDE_EVENT_CONFIG.convoy;
  const bounds = world.bounds;
  const margin = 140;
  const carts: Building[] = [];
  const taken: Rect[] = world.buildings.filter((b) => b.alive).map((b) => b.rect);

  for (let attempt = 0; attempt < 60 && carts.length < cfg.carts; attempt++) {
    const size = buildingSize('cart', rng);
    const cx = rng.range(bounds.x + margin, bounds.x + bounds.w - margin);
    const cy = rng.range(bounds.y + margin, bounds.y + bounds.h - margin);
    const distance = Math.hypot(cx - world.monster.x, cy - world.monster.y);
    if (distance < 260 || distance > 950) continue;
    const rect: Rect = { x: cx - size.w / 2, y: cy - size.h / 2, w: size.w, h: size.h };
    if (taken.some((r) => overlaps(rect, r, 50))) continue;
    taken.push(rect);
    carts.push(new Building('cart', rect, rng, ctx.buildingHpScale * cfg.hpScale));
  }
  return carts;
}

function overlaps(a: Rect, b: Rect, padding: number): boolean {
  return a.x - padding < b.x + b.w && a.x + a.w + padding > b.x && a.y - padding < b.y + b.h && a.y + a.h + padding > b.y;
}

/** One catapult volley: telegraphed circles, then stones that hit whoever stands there. */
function fireVolley(ctx: HordeEventContext): void {
  const { world, rng } = ctx;
  const cfg = HORDE_EVENT_CONFIG.bombardment;
  const bounds = world.bounds;
  const monster = world.monster;
  const aimed = Math.round(cfg.shotsPerVolley * cfg.aimedShare);

  for (let i = 0; i < cfg.shotsPerVolley; i++) {
    const x =
      i < aimed
        ? clamp(monster.x + monster.vx * cfg.telegraphSeconds * 0.5 + rng.range(-90, 90), bounds.x + 40, bounds.x + bounds.w - 40)
        : rng.range(bounds.x + 60, bounds.x + bounds.w - 60);
    const y =
      i < aimed
        ? clamp(monster.y + monster.vy * cfg.telegraphSeconds * 0.5 + rng.range(-90, 90), bounds.y + 40, bounds.y + bounds.h - 40)
        : rng.range(bounds.y + 60, bounds.y + bounds.h - 60);

    world.particles.ring(x, y, '#ff7b31', cfg.radius, cfg.telegraphSeconds, true);
    world.scheduleDelayed(cfg.telegraphSeconds, (w) => {
      const label = t('hordeEvent.bombardment.source');
      // Humans and buildings first, then the monster — the same stone, two halves
      // of the damage model (see `explode` / `explodeOnMonster`).
      w.explode(x, y, cfg.radius, [{ type: 'physical', amount: cfg.humanDamage }], label, { color: '#ff7b31', shake: 0 });
      w.explodeOnMonster(x, y, cfg.radius, [{ type: 'physical', amount: w.monster.maxHp * cfg.monsterDamageFraction }], label, {
        color: '#c84a1e',
        shake: 5,
      });
    });
  }
  world.sound.enemyWindup({ x: monster.x, y: monster.y }, cfg.telegraphSeconds);
}
