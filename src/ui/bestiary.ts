import { DAMAGE_INFO, type DamageType } from '../combat/damage';
import type { Input } from '../core/input';
import { clamp, type Rect } from '../core/math';
import { Human, HUMAN_ARCHETYPES, type HumanId } from '../entities/human';
import { t } from '../i18n';
import { BESTIARY_IDS, enemyBiome, isEnemyKnown } from '../progression/bestiary';
import { type MetaProgress } from '../progression/meta';
import { FONT, PALETTE, rect, type Ui } from './widgets';

export interface BestiaryView {
  scroll: number;
  /** The page open on the right (wide) or full-screen (narrow); null shows the list. */
  selected: HumanId | null;
}

export function newBestiaryView(): BestiaryView {
  return { scroll: 0, selected: null };
}

/** Below this the list and the page can't sit side by side; the page opens over the list. */
const BESTIARY_SPLIT_WIDTH = 820;
const ROW_H = 46;

/**
 * One live `Human` per archetype, used only to draw its portrait — the arena's own
 * procedural figure, so a page can never show something the fight doesn't.
 */
const portraits = new Map<HumanId, Human>();
function portraitOf(id: HumanId): Human {
  let human = portraits.get(id);
  if (!human) {
    human = new Human(id, 0, 0, 0);
    portraits.set(id, human);
  }
  return human;
}

/** Draw a defender's figure fitted into a box of side `size`, feet toward its bottom. */
function drawPortrait(ui: Ui, id: HumanId, cx: number, cy: number, size: number, time: number): void {
  const a = HUMAN_ARCHETYPES[id];
  // Wider than the body itself: a raised weapon or a torch's glow reaches past it.
  const figure = a.radius * (a.role === 'boss' ? 1.9 : 1) * 4.4;
  const k = size / figure;
  const ctx = ui.ctx;
  ctx.save();
  ctx.translate(cx, cy + size * 0.12);
  ctx.scale(k, k);
  portraitOf(id).drawPortrait(ctx, time);
  ctx.restore();
}

/** The "not met yet" stand-in: a dim disc with a question mark. */
function drawUnknown(ui: Ui, cx: number, cy: number, size: number): void {
  const ctx = ui.ctx;
  ctx.fillStyle = 'rgba(40,36,44,0.9)';
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.36, 0, Math.PI * 2);
  ctx.fill();
  ui.text('?', cx, cy + 1, { size: Math.round(size * 0.4), color: PALETTE.dim, align: 'center', baseline: 'middle', bold: true });
}

/**
 * The bestiary: every defender and boss, met or not.
 *
 * Unmet ones keep their place in the list as a question mark with the biome they
 * live in — the same "seeing what's out there is the pull" reason the Lair lists
 * what is still locked. A met boss's page says how to fight it, which is the part
 * players otherwise learn only by dying.
 *
 * Returns true when the player backs out to the menu.
 */
export function drawBestiary(ui: Ui, input: Input, meta: MetaProgress, view: BestiaryView, time: number): boolean {
  ui.scrim(0.94);
  const l = meta.lifetime;
  const known = (id: HumanId): boolean => isEnemyKnown(l, id);

  ui.fittedText(t('bestiary.title'), ui.width / 2, 50, {
    size: 30,
    color: PALETTE.gold,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 10,
    maxWidth: ui.width - 48,
  });
  const met = BESTIARY_IDS.filter(known).length;
  ui.fittedText(t('bestiary.progress', { n: met, total: BESTIARY_IDS.length }), ui.width / 2, 82, {
    size: 14,
    color: PALETTE.muted,
    align: 'center',
    baseline: 'middle',
    italic: true,
    maxWidth: ui.width - 48,
  });

  const top = 108;
  const bottom = ui.height - 70;
  const split = ui.width >= BESTIARY_SPLIT_WIDTH;

  if (split) {
    // The wide layout always has a page open: the first met defender until one is picked.
    if (view.selected === null) view.selected = BESTIARY_IDS.find(known) ?? BESTIARY_IDS[0] ?? null;
    const listW = 300;
    drawList(ui, input, meta, view, rect(40, top, listW, bottom - top), time);
    const page = rect(40 + listW + 24, top, ui.width - 80 - listW - 24, bottom - top);
    if (view.selected) drawPage(ui, meta, view.selected, page, time);
  } else if (view.selected === null) {
    drawList(ui, input, meta, view, rect(16, top, ui.width - 32, bottom - top), time);
  } else {
    drawPage(ui, meta, view.selected, rect(16, top, ui.width - 32, bottom - top), time);
  }

  // On a phone an open page backs out to the list first, then to the menu.
  const back =
    ui.button(rect(ui.width / 2 - 90, ui.height - 54, 180, 40), t('common.back'), { accent: PALETTE.muted, size: 13 }) ||
    input.consumePress('pause');
  if (back && !split && view.selected !== null) {
    view.selected = null;
    return false;
  }
  return back;
}

/** The scrolling roster, with a header row above each of the two groups. */
function drawList(ui: Ui, input: Input, meta: MetaProgress, view: BestiaryView, bounds: Rect, time: number): void {
  ui.panel(bounds, { fill: 'rgba(12,11,15,0.85)' });

  type Row = { kind: 'header'; label: string } | { kind: 'enemy'; id: HumanId };
  const rows: Row[] = [];
  let lastGroup: boolean | null = null;
  for (const id of BESTIARY_IDS) {
    const boss = HUMAN_ARCHETYPES[id].role === 'boss';
    if (boss !== lastGroup) {
      rows.push({ kind: 'header', label: t(boss ? 'bestiary.bosses' : 'bestiary.defenders') });
      lastGroup = boss;
    }
    rows.push({ kind: 'enemy', id });
  }

  const innerTop = bounds.y + 8;
  const innerH = bounds.h - 16;
  const totalH = rows.length * ROW_H;
  const maxScroll = Math.max(0, totalH - innerH);
  if (input.wheel !== 0) view.scroll += (input.wheel > 0 ? 1 : -1) * ROW_H * 2;
  view.scroll = clamp(view.scroll, 0, maxScroll);

  const ctx = ui.ctx;
  ctx.save();
  ctx.beginPath();
  ctx.rect(bounds.x, innerTop, bounds.w, innerH);
  ctx.clip();

  const l = meta.lifetime;
  rows.forEach((row, i) => {
    const y = innerTop + i * ROW_H - view.scroll;
    if (y + ROW_H < innerTop || y > innerTop + innerH) return;

    if (row.kind === 'header') {
      ui.heading(row.label, bounds.x + 16, y + ROW_H / 2 + 4, bounds.w - 32);
      return;
    }

    const id = row.id;
    const a = HUMAN_ARCHETYPES[id];
    const isKnown = isEnemyKnown(l, id);
    const r = rect(bounds.x + 8, y + 3, bounds.w - 16, ROW_H - 6);
    // Rows scrolled under the clip edge must not catch clicks meant for the list above.
    const inView = y >= innerTop - 2 && y + ROW_H <= innerTop + innerH + 2;
    const zone = inView ? ui.hitZone(r) : { hovered: false, clicked: false };
    const selected = view.selected === id;
    if (selected || zone.hovered) {
      ui.panel(r, {
        fill: selected ? 'rgba(42,34,20,0.9)' : 'rgba(30,26,32,0.9)',
        border: selected ? PALETTE.gold : 'rgba(148,138,118,0.3)',
        radius: 6,
        shadow: false,
      });
    }

    const px = r.x + 22;
    const py = r.y + r.h / 2;
    if (isKnown) drawPortrait(ui, id, px, py, 34, time);
    else drawUnknown(ui, px, py, 34);

    ui.fittedText(isKnown ? a.name : t('bestiary.unknownName'), r.x + 48, py, {
      size: 14,
      color: isKnown ? (a.role === 'boss' ? PALETTE.gold : PALETTE.ink) : PALETTE.dim,
      baseline: 'middle',
      bold: a.role === 'boss',
      maxWidth: r.w - 48 - 54,
    });
    const kills = l.killsByEnemy[id] ?? 0;
    if (kills > 0) {
      ui.text(`${kills}`, r.x + r.w - 10, py, { size: 12, color: PALETTE.muted, align: 'right', baseline: 'middle' });
    }

    if (zone.clicked) view.selected = id;
  });
  ctx.restore();

  if (maxScroll > 0) {
    const thumbH = Math.max(24, (innerH * innerH) / totalH);
    const thumbY = innerTop + (innerH - thumbH) * (view.scroll / maxScroll);
    ctx.fillStyle = 'rgba(148,138,118,0.18)';
    ctx.fillRect(bounds.x + bounds.w - 6, innerTop, 3, innerH);
    ctx.fillStyle = 'rgba(216,161,58,0.6)';
    ctx.fillRect(bounds.x + bounds.w - 6, thumbY, 3, thumbH);
  }
}

/** One defender's page: portrait, numbers, what it hits with, what it shrugs off, how to fight it. */
function drawPage(ui: Ui, meta: MetaProgress, id: HumanId, bounds: Rect, time: number): void {
  ui.panel(bounds, { fill: 'rgba(12,11,15,0.85)' });
  const a = HUMAN_ARCHETYPES[id];
  const l = meta.lifetime;
  const boss = a.role === 'boss';
  const biome = t(`menu.biome.${enemyBiome(id)}`);

  const x = bounds.x + 24;
  const w = bounds.w - 48;
  const portrait = Math.min(150, bounds.w * 0.3);
  const textX = x + portrait + 20;
  const textW = w - portrait - 20;

  if (!isEnemyKnown(l, id)) {
    drawUnknown(ui, x + portrait / 2, bounds.y + 30 + portrait / 2, portrait);
    ui.fittedText(t('bestiary.unknownName'), textX, bounds.y + 44, {
      size: 22,
      color: PALETTE.dim,
      baseline: 'middle',
      bold: true,
      maxWidth: textW,
    });
    ui.paragraph(t('bestiary.unknownHint', { biome }), textX, bounds.y + 80, textW, {
      size: 13,
      color: PALETTE.muted,
      lineHeight: 19,
    });
    return;
  }

  // Portrait on a soft disc, so a dark tunic doesn't vanish into the panel.
  const pcx = x + portrait / 2;
  const pcy = bounds.y + 24 + portrait / 2;
  const ctx = ui.ctx;
  const glow = ctx.createRadialGradient(pcx, pcy, 0, pcx, pcy, portrait / 2);
  glow.addColorStop(0, boss ? 'rgba(212,175,55,0.18)' : 'rgba(148,138,118,0.14)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x, bounds.y + 24, portrait, portrait);
  // Clipped to its square, so a weapon's reach never paints over the numbers beside it.
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, bounds.y + 24, portrait, portrait);
  ctx.clip();
  drawPortrait(ui, id, pcx, pcy, portrait, time);
  ctx.restore();

  let ty = bounds.y + 40;
  ui.fittedText(a.name, textX, ty, {
    size: 24,
    color: boss ? PALETTE.gold : PALETTE.ink,
    baseline: 'middle',
    bold: true,
    maxWidth: textW,
  });
  ty += 26;
  ui.fittedText(`${t(`bestiary.roleName.${a.role}`)} · ${biome}`, textX, ty, {
    size: 13,
    color: PALETTE.muted,
    baseline: 'middle',
    italic: true,
    maxWidth: textW,
  });
  ty += 28;

  const rows: Array<[string, string, string]> = [
    [t('bestiary.killed'), `${l.killsByEnemy[id] ?? 0}`, PALETTE.ink],
    [t('bestiary.killedYou'), `${l.deathsByEnemy[id] ?? 0}`, PALETTE.bad],
    [t('bestiary.baseHp'), `${a.hp}`, PALETTE.ink],
  ];
  for (const [label, value, color] of rows) {
    ui.statRow(label, value, textX, ty, textW, { size: 13, color });
    ty += 21;
  }

  let y = Math.max(ty, bounds.y + 24 + portrait) + 18;

  // What it hits with, then what it shrugs off — the two things a build has to answer.
  const dealt = [...new Set(a.damage.map((p) => p.type))];
  y = drawChips(ui, t('bestiary.deals'), dealt.map((type) => ({ type, label: damageName(type) })), x, y, w);

  const resists = (Object.entries(a.resist) as Array<[DamageType, number]>).filter(([, v]) => v !== 0);
  y = drawChips(
    ui,
    t('bestiary.resists'),
    resists.map(([type, v]) => ({
      type,
      label: `${damageName(type)} ${v > 0 ? '' : '+'}${Math.round(Math.abs(v) * 100)}%`,
      weak: v < 0,
    })),
    x,
    y,
    w,
    t('bestiary.noResists'),
  );

  y += 6;
  ui.heading(t(boss ? 'bestiary.howToFight' : 'bestiary.notes'), x, y, w);
  y += 28;
  ui.paragraph(t(boss ? `bestiary.tip.${id}` : `bestiary.role.${a.role}`), x, y, w, {
    size: 13,
    color: PALETTE.ink,
    lineHeight: 20,
  });
}

function damageName(type: DamageType): string {
  return DAMAGE_INFO[type]?.name ?? type;
}

/** A labelled row of damage-type chips; returns the y just past it. */
function drawChips(
  ui: Ui,
  label: string,
  chips: Array<{ type: DamageType; label: string; weak?: boolean }>,
  x: number,
  y: number,
  w: number,
  empty?: string,
): number {
  ui.text(label, x, y, { size: 12, color: PALETTE.muted, baseline: 'middle', bold: true, letterSpacing: 1 });
  y += 20;
  if (chips.length === 0) {
    ui.text(empty ?? '—', x, y, { size: 12, color: PALETTE.dim, baseline: 'middle', italic: true });
    return y + 26;
  }
  let cx = x;
  for (const chip of chips) {
    const color = chip.weak ? PALETTE.good : (DAMAGE_INFO[chip.type]?.color ?? PALETTE.ink);
    ui.ctx.font = `12px ${FONT}`;
    const cw = Math.min(w, ui.ctx.measureText(chip.label).width + 24);
    if (cx + cw > x + w && cx > x) {
      cx = x;
      y += 26;
    }
    ui.panel(rect(cx, y - 10, cw, 20), {
      fill: 'rgba(255,255,255,0.05)',
      border: color,
      radius: 10,
      shadow: false,
    });
    ui.text(chip.label, cx + cw / 2, y, { size: 12, color, align: 'center', baseline: 'middle' });
    cx += cw + 6;
  }
  return y + 30;
}
