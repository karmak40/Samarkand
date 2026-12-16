import { t } from './i18n';
import type { SkillCard } from './progression/skills';

// Horde trophies — kept apart from `balance.horde.ts` so that file stays free of
// i18n and can be shared with the leaderboard function, which only needs numbers.

/**
 * The trophies themselves. Most are plain stat lines; `horde-slow-bell` and
 * `horde-second-breath` are read by id in `Game` (the wave clock and a heal), and
 * `horde-second-breath` never runs out, so a choice is never empty.
 */
export const HORDE_TROPHIES: readonly SkillCard[] = [
  {
    id: 'horde-war-drum',
    get name() { return t('trophy.horde-war-drum.name'); },
    rarity: 'epic',
    enabled: true,
    get description() { return t('trophy.horde-war-drum.description'); },
    tags: ['damage'],
    maxStacks: 3,
    modifiers: [
      { key: 'damage', mult: 0.25 },
      { key: 'attackSpeed', mult: 0.1 },
    ],
  },
  {
    id: 'horde-bone-rampart',
    get name() { return t('trophy.horde-bone-rampart.name'); },
    rarity: 'epic',
    enabled: true,
    get description() { return t('trophy.horde-bone-rampart.description'); },
    tags: ['defense'],
    maxStacks: 3,
    modifiers: [
      { key: 'armor', flat: 25 },
      { key: 'maxHp', flat: 60 },
    ],
  },
  {
    id: 'horde-blood-tide',
    get name() { return t('trophy.horde-blood-tide.name'); },
    rarity: 'epic',
    enabled: true,
    get description() { return t('trophy.horde-blood-tide.description'); },
    tags: ['lifesteal'],
    maxStacks: 3,
    modifiers: [
      { key: 'lifesteal', flat: 0.05 },
      { key: 'hpRegen', flat: 2 },
    ],
  },
  {
    id: 'horde-carrion-feast',
    get name() { return t('trophy.horde-carrion-feast.name'); },
    rarity: 'rare',
    enabled: true,
    get description() { return t('trophy.horde-carrion-feast.description'); },
    tags: ['lifesteal'],
    maxStacks: 2,
    modifiers: [
      { key: 'soulGain', mult: 0.3 },
      { key: 'pickupRadius', mult: 0.6 },
    ],
  },
  {
    id: 'horde-siege-maw',
    get name() { return t('trophy.horde-siege-maw.name'); },
    rarity: 'rare',
    enabled: true,
    get description() { return t('trophy.horde-siege-maw.description'); },
    tags: ['destruction'],
    maxStacks: 2,
    modifiers: [
      { key: 'areaSize', mult: 0.25 },
      { key: 'knockback', mult: 0.3 },
    ],
  },
  {
    id: 'horde-slow-bell',
    get name() { return t('trophy.horde-slow-bell.name'); },
    rarity: 'legendary',
    enabled: true,
    get description() { return t('trophy.horde-slow-bell.description'); },
    tags: ['defense'],
    maxStacks: 2,
  },
  {
    id: 'horde-second-breath',
    get name() { return t('trophy.horde-second-breath.name'); },
    rarity: 'rare',
    enabled: true,
    get description() { return t('trophy.horde-second-breath.description'); },
    tags: ['defense'],
    maxStacks: 999,
  },
];

/** How much `horde-slow-bell` stretches the gap between waves, per stack. */
export const SLOW_BELL_INTERVAL_SCALE = 1.12;
/** Share of max health `horde-second-breath` restores. */
export const SECOND_BREATH_HEAL = 0.6;
