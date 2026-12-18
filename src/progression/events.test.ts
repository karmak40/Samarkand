import { describe, expect, it } from 'vitest';
import { RNG } from '../core/rng';
import { EN } from '../i18n/dict.en';
import { ASHES, ashLayout, burnSettlement, newAshes, sanitizeAshes, totalBurned, towersFallen } from './ashes';
import { pickEvent, resolveChoice, RUN_EVENTS, soulsFor } from './events';
import { OMENS, omenFacts, omenFor } from './omens';
import { BARK_TUNING, BARK_VARIANTS, Barks } from '../world/barks';
import { EPITHET_IDS, type EpithetInput, runEpithet } from './epithet';

describe('events', () => {
  it('every scene and answer has its words', () => {
    for (const event of RUN_EVENTS) {
      for (const key of ['title', 'story']) expect(EN[`event.${event.id}.${key}`], `${event.id}.${key}`).toBeDefined();
      for (const choice of event.choices) {
        const base = `event.${event.id}.${choice.id}`;
        expect(EN[base], base).toBeDefined();
        expect(EN[`${base}.hint`], `${base}.hint`).toBeDefined();
        if (choice.outcomes.length > 1) {
          choice.outcomes.forEach((_, i) => expect(EN[`${base}.result.${i}`], `${base}.result.${i}`).toBeDefined());
        } else {
          expect(EN[`${base}.result`], `${base}.result`).toBeDefined();
        }
      }
    }
  });

  it('every answer costs or risks something, or is the plain way out', () => {
    for (const event of RUN_EVENTS) expect(event.choices.length).toBeGreaterThanOrEqual(2);
  });

  it('does not repeat a scene within a run while fresh ones remain', () => {
    const rng = new RNG(7);
    const seen = new Set<string>();
    for (let i = 0; i < RUN_EVENTS.length; i++) {
      const event = pickEvent(rng, seen);
      expect(seen.has(event.id)).toBe(false);
      seen.add(event.id);
    }
    expect(pickEvent(rng, seen)).toBeDefined();
  });

  it('lands on every outcome of a gamble over enough rolls', () => {
    const well = RUN_EVENTS.find((e) => e.id === 'well')!.choices[0]!;
    const rng = new RNG(3);
    const hits = new Set<number>();
    for (let i = 0; i < 200; i++) hits.add(resolveChoice(well, rng));
    expect([...hits].sort()).toEqual([0, 1]);
  });

  it('pays more souls deeper in', () => {
    expect(soulsFor({ base: 30, perDepth: 5 }, 10)).toBeGreaterThan(soulsFor({ base: 30, perDepth: 5 }, 2));
  });
});

describe('ashes', () => {
  it('counts what burned, per land', () => {
    const a = newAshes();
    burnSettlement(a, 1);
    burnSettlement(a, 1);
    burnSettlement(a, 3);
    expect(a.burned).toEqual([2, 0, 1]);
    expect(totalBurned(a)).toBe(3);
  });

  it('lays every land out the same for everyone, burning from the rim in', () => {
    const layout = ashLayout();
    expect(layout.length).toBe(ASHES.villagesPerLand * 3);
    const land1 = layout.filter((v) => v.land === 1).sort((a, b) => a.order - b.order);
    const r = (v: { x: number; y: number }): number => Math.hypot(v.x, v.y);
    expect(r(land1[0]!)).toBeGreaterThan(r(land1[land1.length - 1]!));
  });

  it('brings down a tower per victory, no more than there are', () => {
    expect(towersFallen(3)).toBe(3);
    expect(towersFallen(99)).toBe(ASHES.towers);
  });

  it('reads a save defensively', () => {
    expect(sanitizeAshes(null)).toEqual(newAshes());
    expect(sanitizeAshes({ burned: [5, 'x', -2] })).toEqual({ burned: [5, 0, 0] });
  });
});

describe('epithet', () => {
  const base: EpithetInput = {
    kills: 30,
    buildings: 2,
    roomsCleared: 2,
    timesHit: 30,
    bestKillStreak: 5,
    outcome: 'death',
    damageByType: { physical: 100, fire: 0, poison: 0, frost: 0, lightning: 0, unholy: 0, holy: 0, true: 0 },
    totalDamage: 100,
    thrallKills: 0,
    possessedKills: 0,
    nemesisSlain: false,
  };

  it('names the rarest thing about the run first', () => {
    expect(runEpithet({ ...base, nemesisSlain: true, buildings: 99 })).toBe('hunterbane');
    expect(runEpithet({ ...base, buildings: 20 })).toBe('villageEater');
    expect(runEpithet({ ...base, damageByType: { ...base.damageByType, fire: 60 }, totalDamage: 100 })).toBe('pyre');
    expect(runEpithet({ ...base, roomsCleared: 0 })).toBe('whelp');
    expect(runEpithet(base)).toBe('nameless');
  });

  it('every name has its words', () => {
    for (const id of EPITHET_IDS) expect(EN[`epithet.${id}`], id).toBeDefined();
  });
});

describe('omens', () => {
  it('a seed gives every land its omen, the same every time', () => {
    for (const land of [1, 2, 3] as const) expect(omenFor(12345, land)).toBe(omenFor(12345, land));
  });

  it('spreads over every omen across seeds', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 400; seed++) seen.add(omenFor(seed * 7919, 1).id);
    expect(seen.size).toBe(OMENS.length);
  });

  it('every omen and every fact it states has its words', () => {
    for (const omen of OMENS) {
      expect(EN[`omen.${omen.id}.name`], omen.id).toBeDefined();
      for (const fact of omenFacts(omen)) expect(EN[`omen.fact.${fact.key}`], `${omen.id}:${fact.key}`).toBeDefined();
    }
  });
});

describe('barks', () => {
  const texts = { lines: [] as string[], add(_x: number, _y: number, text: string): void { this.lines.push(text); } };

  it('every line has its words', () => {
    for (const [kind, n] of Object.entries(BARK_VARIANTS)) {
      for (let i = 0; i < n; i++) expect(EN[`bark.${kind}.${i}`], `${kind}.${i}`).toBeDefined();
    }
  });

  it('a crowd does not all shout at once, but a messenger always does', () => {
    const barks = new Barks();
    const at = { x: 0, y: 0, radius: 10 };
    texts.lines = [];
    expect(barks.say(at, 'spot', texts, at)).toBe(true);
    expect(barks.say(at, 'spot', texts, at)).toBe(false);
    expect(barks.say(at, 'messenger', texts, at)).toBe(true);
    barks.update(BARK_TUNING.cooldown + 0.01);
    expect(barks.say(at, 'arms', texts, at)).toBe(true);
    expect(texts.lines.length).toBe(3);
  });

  it('nobody far from the monster is heard', () => {
    const barks = new Barks();
    expect(barks.say({ x: 0, y: 0, radius: 10 }, 'spot', texts, { x: BARK_TUNING.range + 1, y: 0 })).toBe(false);
  });
});
