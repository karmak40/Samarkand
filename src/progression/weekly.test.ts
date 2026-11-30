import { describe, expect, it } from 'vitest';
import { secondsUntilNextWeek, WEEKLY_MODIFIERS, weekIndex, weeklyModifier, weeklyModifierFor } from './weekly';

const at = (iso: string): number => Date.parse(iso);

describe('the week', () => {
  it('turns over on Monday 00:00 UTC', () => {
    // 2026-11-29 is a Sunday, 2026-11-30 a Monday.
    expect(weekIndex(at('2026-11-29T23:59:59Z'))).toBe(weekIndex(at('2026-11-23T00:00:00Z')));
    expect(weekIndex(at('2026-11-30T00:00:00Z'))).toBe(weekIndex(at('2026-11-29T23:59:59Z')) + 1);
  });

  it('never repeats a rule two weeks running', () => {
    const monday = at('2026-11-30T12:00:00Z');
    for (let w = 0; w < 20; w++) {
      const a = weeklyModifier(monday + w * 7 * 86_400_000);
      const b = weeklyModifier(monday + (w + 1) * 7 * 86_400_000);
      expect(a.id).not.toBe(b.id);
    }
  });

  it('is the same for a daily key as for any moment of that day', () => {
    expect(weeklyModifierFor('2026-12-02').id).toBe(weeklyModifier(at('2026-12-02T03:00:00Z')).id);
  });

  it('counts down to the next Monday', () => {
    expect(secondsUntilNextWeek(at('2026-11-29T23:00:00Z'))).toBe(3600);
  });

  it('only ever names stats and sane multipliers', () => {
    for (const m of WEEKLY_MODIFIERS) {
      for (const v of [m.enemyHp, m.enemyDamage, m.enemyBudget, m.soulReward]) if (v !== undefined) expect(v).toBeGreaterThan(0.5);
    }
  });
});
