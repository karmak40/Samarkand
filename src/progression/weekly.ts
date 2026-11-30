import { type StatKey } from './stats';

/**
 * The week's twist on the daily hunt.
 *
 * A daily seed alone gives every player the same map; a modifier that holds for a
 * whole week gives the week a character — seven days of the same rule, seven
 * different maps to test it on. It lives on the daily hunt only: that is the mode
 * everyone plays on equal terms, so a shared rule there is a shared conversation,
 * while the campaign stays the game the player tuned for themselves.
 *
 * Every modifier is built from knobs the ascension ladder already turns (enemy
 * health, damage, head count, the souls banked) plus plain stat modifiers on the
 * monster — nothing here needs a code path of its own. Most trade a harder hunt for
 * a richer one, so a hard week is still worth playing.
 *
 * Weeks start on Monday, UTC, like the daily: the same week for everyone. The order
 * is a fixed rotation rather than a hash, so the same twist never comes back two
 * weeks running.
 */
export interface WeeklyModifier {
  readonly id: string;
  readonly enemyHp?: number;
  readonly enemyDamage?: number;
  /** Share of each room's spawn budget, like the ladder's `enemyBudget`. */
  readonly enemyBudget?: number;
  /** Multiplier on the souls the run banks at the end. */
  readonly soulReward?: number;
  readonly monster?: readonly { key: StatKey; mult?: number; flat?: number }[];
}

export const WEEKLY_MODIFIERS: readonly WeeklyModifier[] = [
  { id: 'blood-moon', enemyDamage: 1.25, soulReward: 1.5 },
  {
    id: 'glass-fangs',
    monster: [
      { key: 'damage', mult: 0.45 },
      { key: 'maxHp', mult: -0.35 },
    ],
  },
  { id: 'tocsin', enemyBudget: 1.35, soulReward: 1.3 },
  { id: 'iron-faith', enemyHp: 1.4, soulReward: 1.25, monster: [{ key: 'critChance', flat: 0.1 }] },
  {
    id: 'storm',
    enemyDamage: 1.15,
    monster: [
      { key: 'moveSpeed', mult: 0.25 },
      { key: 'attackSpeed', mult: 0.2 },
    ],
  },
  {
    id: 'famine',
    soulReward: 1.2,
    monster: [
      { key: 'lifesteal', flat: 0.06 },
      { key: 'maxHp', mult: -0.2 },
    ],
  },
];

const DAY_MS = 86_400_000;

/**
 * Weeks since the epoch, Monday to Sunday in UTC. Day 0 (1 January 1970) was a
 * Thursday; shifting by three puts every boundary on a Monday.
 */
export function weekIndex(nowMs: number): number {
  return Math.floor((Math.floor(nowMs / DAY_MS) + 3) / 7);
}

export function weeklyModifier(nowMs: number = Date.now()): WeeklyModifier {
  const n = WEEKLY_MODIFIERS.length;
  return WEEKLY_MODIFIERS[((weekIndex(nowMs) % n) + n) % n]!;
}

/** The modifier for the week a daily key (`YYYY-MM-DD`) falls in. */
export function weeklyModifierFor(dailyKey: string): WeeklyModifier {
  const ms = Date.parse(`${dailyKey}T12:00:00Z`);
  return weeklyModifier(Number.isFinite(ms) ? ms : Date.now());
}

/** Seconds until the next Monday 00:00 UTC. */
export function secondsUntilNextWeek(nowMs: number = Date.now()): number {
  const next = (weekIndex(nowMs) + 1) * 7 - 3;
  return Math.max(0, Math.round((next * DAY_MS - nowMs) / 1000));
}
