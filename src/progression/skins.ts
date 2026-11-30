/**
 * Skins: the monster's colours, bought with souls. Purely cosmetic.
 *
 * A skin repaints the body's three colours — flesh, the darker accent, the glow —
 * on whatever body is chosen, so one purchase dresses every species. It is laid on
 * the base body before temporary forms, so a boon still shows when it takes over:
 * that tint is information, a skin is taste. A mutation that would recolour the
 * body is overruled by a worn skin; that is the point of wearing one.
 *
 * Priced in the same band as a mid-tier card. Nothing here changes a number in a
 * fight, which is what lets it be sold for the same currency as power without
 * becoming power.
 */
export interface SkinDef {
  readonly id: string;
  readonly price: number;
  /** Null for the body's own colours. */
  readonly colors: { readonly bodyColor: string; readonly accentColor: string; readonly glowColor: string } | null;
}

export const SKINS: readonly SkinDef[] = [
  { id: 'natural', price: 0, colors: null },
  { id: 'ash', price: 400, colors: { bodyColor: '#3a3836', accentColor: '#6e6a64', glowColor: '#e8e2d4' } },
  { id: 'ember', price: 500, colors: { bodyColor: '#33160e', accentColor: '#8a2a12', glowColor: '#ff7b31' } },
  { id: 'abyss', price: 500, colors: { bodyColor: '#0f1a2a', accentColor: '#1f3f66', glowColor: '#5ad0ff' } },
  { id: 'plague', price: 500, colors: { bodyColor: '#1f2614', accentColor: '#4d5a1e', glowColor: '#b9e04a' } },
  { id: 'gilded', price: 800, colors: { bodyColor: '#141210', accentColor: '#5a4416', glowColor: '#f2c14e' } },
  { id: 'bone', price: 800, colors: { bodyColor: '#cfc6b0', accentColor: '#8c7f66', glowColor: '#c0343c' } },
  { id: 'void', price: 1200, colors: { bodyColor: '#120a1c', accentColor: '#3b1658', glowColor: '#ff4fd8' } },
];

export const DEFAULT_SKIN_ID = 'natural';

const BY_ID = new Map(SKINS.map((s) => [s.id, s]));

export function getSkin(id: string): SkinDef | undefined {
  return BY_ID.get(id);
}
