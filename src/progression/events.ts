import type { RNG } from '../core/rng';

/**
 * Events: the stops on the map between fights that are a choice, not a shop.
 *
 * Each is a small scene with two answers, and every answer costs something or risks
 * something — a choice with a free right answer is a toll gate, not a decision. The
 * texts live in the dictionaries under `event.<id>.*`; the numbers live here.
 */
export type EventEffect =
  /** Heal a fraction of max health. */
  | { kind: 'heal'; fraction: number }
  /** Lose a fraction of max health — never the last point of it. */
  | { kind: 'hurt'; fraction: number }
  /** Souls for this run, growing with how deep the stop is. */
  | { kind: 'souls'; base: number; perDepth: number }
  /** Free card drafts, right after the event. */
  | { kind: 'draft'; count: number }
  /** A random curse, as from the cursed altar. */
  | { kind: 'curse' }
  /** Max health for the rest of the run, as a multiplier bonus. */
  | { kind: 'maxHp'; mult: number }
  /** The Carnage hunter hears of you: one rank stronger. */
  | { kind: 'hunter' };

export interface EventOutcome {
  weight: number;
  effects: readonly EventEffect[];
}

export interface EventChoice {
  id: string;
  /** Souls this answer costs up front; the button is off without them. */
  costSouls?: number;
  outcomes: readonly EventOutcome[];
}

export interface RunEvent {
  id: string;
  choices: readonly EventChoice[];
}

export const RUN_EVENTS: readonly RunEvent[] = [
  {
    id: 'captive',
    choices: [
      { id: 'devour', outcomes: [{ weight: 1, effects: [{ kind: 'heal', fraction: 0.4 }] }] },
      { id: 'release', outcomes: [{ weight: 1, effects: [{ kind: 'draft', count: 1 }, { kind: 'hunter' }] }] },
    ],
  },
  {
    id: 'ransom',
    choices: [
      { id: 'take', outcomes: [{ weight: 1, effects: [{ kind: 'souls', base: 30, perDepth: 5 }] }] },
      { id: 'burn', outcomes: [{ weight: 1, effects: [{ kind: 'draft', count: 1 }, { kind: 'hurt', fraction: 0.15 }] }] },
    ],
  },
  {
    id: 'well',
    choices: [
      {
        id: 'drink',
        outcomes: [
          { weight: 55, effects: [{ kind: 'maxHp', mult: 0.2 }] },
          { weight: 45, effects: [{ kind: 'curse' }] },
        ],
      },
      { id: 'pass', outcomes: [{ weight: 1, effects: [] }] },
    ],
  },
  {
    id: 'hermit',
    choices: [
      { id: 'pay', costSouls: 40, outcomes: [{ weight: 1, effects: [{ kind: 'draft', count: 1 }] }] },
      { id: 'kill', outcomes: [{ weight: 1, effects: [{ kind: 'souls', base: 12, perDepth: 2 }] }] },
    ],
  },
  {
    id: 'battlefield',
    choices: [
      {
        id: 'feast',
        outcomes: [{ weight: 1, effects: [{ kind: 'heal', fraction: 0.25 }, { kind: 'souls', base: 10, perDepth: 0 }] }],
      },
      {
        id: 'search',
        outcomes: [
          { weight: 60, effects: [{ kind: 'draft', count: 1 }] },
          { weight: 40, effects: [{ kind: 'hurt', fraction: 0.2 }] },
        ],
      },
    ],
  },
  {
    id: 'moon',
    choices: [
      { id: 'sacrifice', outcomes: [{ weight: 1, effects: [{ kind: 'hurt', fraction: 0.3 }, { kind: 'draft', count: 2 }] }] },
      { id: 'leave', outcomes: [{ weight: 1, effects: [] }] },
    ],
  },
];

/** An event this run has not shown yet, or any once all have been. */
export function pickEvent(rng: RNG, seen: ReadonlySet<string>): RunEvent {
  const fresh = RUN_EVENTS.filter((e) => !seen.has(e.id));
  const pool = fresh.length > 0 ? fresh : RUN_EVENTS;
  return pool[Math.floor(rng.next() * pool.length)] ?? RUN_EVENTS[0]!;
}

/** Which outcome a choice lands on — index into `choice.outcomes`. */
export function resolveChoice(choice: EventChoice, rng: RNG): number {
  const total = choice.outcomes.reduce((sum, o) => sum + o.weight, 0);
  let roll = rng.next() * total;
  for (let i = 0; i < choice.outcomes.length; i++) {
    roll -= choice.outcomes[i]!.weight;
    if (roll < 0) return i;
  }
  return choice.outcomes.length - 1;
}

export function soulsFor(effect: { base: number; perDepth: number }, depth: number): number {
  return Math.round(effect.base + effect.perDepth * Math.max(0, depth));
}
