import { describe, expect, it } from 'vitest';
import { musicLevels, type MusicMix } from './music';

const mix = (over: Partial<MusicMix>): MusicMix => ({ scene: 'menu', tension: 0, danger: 0, held: false, ...over });

describe('the score', () => {
  it('plays one piece at a time', () => {
    expect(musicLevels(mix({ scene: 'menu' }))).toEqual({ menu: 1, calm: 0, fight: 0, boss: 0 });
    expect(musicLevels(mix({ scene: 'boss', tension: 1 }))).toEqual({ menu: 0, calm: 0, fight: 0, boss: 1 });
  });

  it('brings the drums in over the road melody as a fight heats up', () => {
    const road = musicLevels(mix({ scene: 'road', tension: 1 }));
    expect(road.calm).toBeGreaterThan(0);
    expect(road.fight).toBe(0);
    const cool = musicLevels(mix({ scene: 'fight', tension: 0.2 }));
    const hot = musicLevels(mix({ scene: 'fight', tension: 1 }));
    expect(cool.fight).toBeGreaterThan(0.4);
    expect(hot.fight).toBeGreaterThan(cool.fight);
    expect(hot).toMatchObject({ calm: 1, fight: 1 });
  });

  it('drops the drums once the room is cleared', () => {
    expect(musicLevels(mix({ scene: 'fight', tension: 0.05 }))).toMatchObject({ calm: 1, fight: 0 });
  });

  it('steps back behind a window and stops for an ad', () => {
    expect(musicLevels(mix({ scene: 'boss', held: true })).boss).toBeLessThan(0.6);
    expect(Object.values(musicLevels(mix({ scene: 'silence', tension: 1 })))).toEqual([0, 0, 0, 0]);
  });
});
