import { describe, expect, it } from 'vitest';
import { MUTATIONS } from './evolution';
import { SKILL_CARDS } from './skills';
import { SPECIES } from './species';
import { StatSheet } from './stats';
import { SYNERGIES, synergiesCompletedBy, SynergyTracker } from './synergy';

describe('the synergy table', () => {
  it('has unique ids and unique granted behaviours', () => {
    expect(new Set(SYNERGIES.map((s) => s.id)).size).toBe(SYNERGIES.length);
    expect(new Set(SYNERGIES.map((s) => s.grants)).size).toBe(SYNERGIES.length);
  });

  it('never needs a behaviour only a synergy grants — no recipe feeds on another', () => {
    const granted = new Set<string>(SYNERGIES.map((s) => s.grants));
    for (const def of SYNERGIES) {
      for (const slot of def.requires) {
        for (const flag of slot) expect(granted.has(flag)).toBe(false);
      }
    }
  });

  it('can actually be formed: every slot is offered by some card, mutation or body', () => {
    const offered = new Set<string>([
      ...SKILL_CARDS.flatMap((c) => c.behaviors ?? []),
      ...MUTATIONS.flatMap((m) => m.behaviors ?? []),
      ...SPECIES.flatMap((s) => s.behaviors ?? []),
    ]);
    for (const def of SYNERGIES) {
      for (const slot of def.requires) {
        expect(slot.some((flag) => offered.has(flag)), `${def.id} slot ${slot.join('|')}`).toBe(true);
      }
    }
  });
});

describe('forming a synergy', () => {
  const pyre = SYNERGIES.find((s) => s.id === 'funeral-pyre')!;
  const reaper = SYNERGIES.find((s) => s.id === 'reaper')!;

  it('forms once every slot is held, and grants its behaviour', () => {
    const stats = new StatSheet();
    const tracker = new SynergyTracker();

    stats.addBehavior('explodeOnKill');
    expect(tracker.refresh(stats)).toEqual([]);
    expect(stats.has(pyre.grants)).toBe(false);

    stats.addBehavior('burningGround');
    expect(tracker.refresh(stats)).toEqual([pyre]);
    expect(stats.has(pyre.grants)).toBe(true);
    expect(tracker.has('funeral-pyre')).toBe(true);
  });

  it('announces a synergy once, not every frame', () => {
    const stats = new StatSheet();
    const tracker = new SynergyTracker();
    stats.addBehavior('explodeOnKill');
    stats.addBehavior('burningGround');
    tracker.refresh(stats);
    expect(tracker.refresh(stats)).toEqual([]);
    expect(stats.count(pyre.grants)).toBe(1);
  });

  it('accepts any behaviour in a slot', () => {
    for (const fear of ['fearOnKill', 'terrorAura'] as const) {
      const stats = new StatSheet();
      const tracker = new SynergyTracker();
      stats.addBehavior('executeWeak');
      stats.addBehavior(fear);
      expect(tracker.refresh(stats)).toContain(reaper);
    }
  });

  it('takes the synergy back when half of it wears off', () => {
    const stats = new StatSheet();
    const tracker = new SynergyTracker();
    stats.addBehavior('explodeOnKill');
    stats.addBehavior('burningGround');
    tracker.refresh(stats);

    // A relic's temporary form expiring, say.
    stats.removeBehavior('burningGround');
    tracker.refresh(stats);
    expect(stats.has(pyre.grants)).toBe(false);
    expect(tracker.list).toEqual([]);
  });
});

describe('what a pick would complete', () => {
  it('names the synergy a card would finish, and nothing already formed', () => {
    const stats = new StatSheet();
    stats.addBehavior('explodeOnKill');
    expect(synergiesCompletedBy(stats, ['burningGround']).map((s) => s.id)).toEqual([
      'funeral-pyre',
    ]);
    expect(synergiesCompletedBy(stats, undefined)).toEqual([]);

    stats.addBehavior('burningGround');
    expect(synergiesCompletedBy(stats, ['burningGround'])).toEqual([]);
  });

  it('can name two at once', () => {
    const stats = new StatSheet();
    stats.addBehavior('explodeOnKill');
    stats.addBehavior('poisonCloud');
    expect(synergiesCompletedBy(stats, ['burningGround']).map((s) => s.id).sort()).toEqual([
      'funeral-pyre',
      'smoldering-plague',
    ]);
  });
});
