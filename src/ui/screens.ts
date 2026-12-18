import { leaderboardAvailable } from '../core/leaderboard';
import { type QuestDef } from '../progression/quests';
import { weeklyModifier } from '../progression/weekly';
import { BOSS_RUSH_STAGES, HORDE_LEVELS } from '../balance';
import { DAMAGE_INFO, DAMAGE_TYPES } from '../combat/damage';
import type { Input } from '../core/input';
import { clamp, type Rect, TAU } from '../core/math';
import { HUMAN_ARCHETYPES } from '../entities/human';
import type { Monster } from '../entities/monster';
import { t } from '../i18n';
import {
  achievementName,
  type AchievementDef,
} from '../progression/achievements';
import { ascensionRungName } from '../progression/ascension';
import { BESTIARY_IDS, isEnemyKnown } from '../progression/bestiary';
import { type Curse, getCurse } from '../progression/curses';
import { dailyKey, dailySeed, formatCountdown, secondsUntilNextDaily, seedLabel } from '../progression/daily';
import { streakReward } from '../progression/streak';
import { challengeVerdict } from '../progression/challenge';
import { ASHES, totalBurned, towersFallen } from '../progression/ashes';
import { drawAshMap } from './ashmap';
import { type Mutation } from '../progression/evolution';
import { type UnlockGoal } from '../progression/goal';
import { type MetaProgress } from '../progression/meta';
import { getCard, RARITY, tagLabel, type RawModifier, type SkillCard } from '../progression/skills';
import {
  getSynergy,
  SYNERGIES,
  synergiesCompletedBy,
  synergyDescription,
  synergyName,
  type SynergyDef,
} from '../progression/synergy';
import {
  formatStat,
  LOWER_IS_BETTER,
  statBarFraction,
  statBarRange,
  statLabel,
  type StatKey,
  type StatSheet,
} from '../progression/stats';
import type { RunStats } from '../stats/tracker';
import { unlockName } from './lair';
import { drawCurseList } from './run-screens';
import { type CardSlot, formatNumber, formatTime, layoutCardSlots, PALETTE, rect, type Ui } from './widgets';

/** Cards the player can pick from, plus a reroll. */
export interface CardChoiceResult {
  picked: number;
  rerolled: boolean;
  adRerolled: boolean;
}

/**
 * Post-room card draft.
 *
 * Three cards, keyboard shortcuts 1-3, and an optional reroll priced in souls.
 * The whole screen is modal — the simulation is paused behind it.
 */
export function drawCardSelect(
  ui: Ui,
  input: Input,
  cards: readonly SkillCard[],
  context: {
    title: string;
    subtitle: string;
    rerollCost: number;
    souls: number;
    canReroll: boolean;
    stats: StatSheet;
    /**
     * A second, ad-gated reroll — sold only at the market, where a draft is a paid
     * good rather than a level's own reward, so the souls-vs-ad trade actually means
     * something. `pending` covers the gap while the ad plays: the button below turns
     * into a status line rather than staying clickable, the same way `revive.ts`
     * keeps a settled ad from being requested twice.
     */
    adReroll?: { available: boolean; pending: boolean };
  },
): CardChoiceResult {
  ui.scrim(0.82);

  const result: CardChoiceResult = { picked: -1, rerolled: false, adRerolled: false };

  ui.fittedText(context.title, ui.width / 2, 78, {
    size: 30,
    color: PALETTE.ink,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 8,
    maxWidth: ui.width - 48,
  });
  ui.fittedText(context.subtitle, ui.width / 2, 112, {
    size: 14,
    color: PALETTE.muted,
    align: 'center',
    baseline: 'middle',
    italic: true,
    maxWidth: ui.width - 48,
  });

  // The full stat sidebar needs its own ~300px column; on anything narrower than
  // that plus a usable card row, it's dropped rather than squeezed in. Cards are
  // laid out in the width that remains, then shifted right past it.
  const fullWidth = ui.width;
  const sidebarReserved = SIDEBAR_W + SIDEBAR_GAP + SIDEBAR_MARGIN;
  const showSidebar = fullWidth >= sidebarReserved + 640;
  if (showSidebar) ui.width = fullWidth - sidebarReserved;

  // Below this, three cards can't hold a floor width wide enough to read a
  // description in without the row running off both edges of the screen — they
  // stack into one column instead, each full width.
  const layout = layoutCardSlots(ui, cards.length, {
    stackedBreakpoint: 640,
    grid: {
      // Floors keep the layout sane on very small windows instead of producing
      // negative-sized panels.
      minW: 120,
      maxW: 280,
      sideMargin: 120,
      minH: 200,
      maxH: 380,
      heightMargin: 300,
      gap: 26,
      centerOffset: 20,
    },
    stacked: {
      margin: 20,
      gap: 10,
      top: 140,
      minRowH: 76,
      maxRowH: 128,
      bottomMargin: context.canReroll ? (context.adReroll ? 156 : 110) : 50,
    },
  });
  ui.width = fullWidth;

  const contentOffsetX = showSidebar && !layout.stacked ? sidebarReserved : 0;
  const contentCenterX = contentOffsetX + (fullWidth - contentOffsetX) / 2;
  const cardsBottom = layout.bottom;

  // Preview the hovered card's stat changes in the sidebar before drawing anything
  // interactive, so hover order doesn't matter — `isHovered` alone has no side effects.
  let hoveredCard: SkillCard | undefined;
  if (!layout.stacked) {
    for (let i = 0; i < cards.length; i++) {
      if (ui.isHovered(shiftRect(layout.slots[i]!.bounds, contentOffsetX))) {
        hoveredCard = cards[i];
        break;
      }
    }
  }
  if (contentOffsetX > 0) {
    drawStatSidebar(ui, context.stats, hoveredCard?.modifiers, SIDEBAR_MARGIN, 140, SIDEBAR_W, ui.height - 40);
  }

  if (!layout.stacked) {
    cards.forEach((card, i) => {
      const slotBounds = shiftRect(layout.slots[i]!.bounds, contentOffsetX);
      const zone = ui.hitZone(slotBounds);
      const hovered = zone.hovered;
      const style = RARITY[card.rarity];
      const completes = synergiesCompletedBy(context.stats, card.behaviors);

      // Hovered card lifts slightly — cheap, readable affordance.
      const lift = hovered ? 8 : 0;
      const bounds = rect(slotBounds.x, slotBounds.y - lift, slotBounds.w, slotBounds.h);

      ui.panel(bounds, {
        fill: hovered ? 'rgba(30,26,32,0.97)' : 'rgba(16,15,19,0.95)',
        border: completes[0]?.color ?? (hovered ? style.glow : style.color),
        radius: 8,
      });

      // Rarity glow along the top edge.
      const ctx = ui.ctx;
      ctx.save();
      ui.roundRect(bounds, 8);
      ctx.clip();
      const grad = ctx.createLinearGradient(0, bounds.y, 0, bounds.y + 90);
      grad.addColorStop(0, hexToRgba(style.color, hovered ? 0.4 : 0.22));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(bounds.x, bounds.y, bounds.w, 90);
      ctx.restore();

      drawCardSigil(ui, card, bounds.x + bounds.w / 2, bounds.y + 74, style.glow, hovered);

      ui.text(style.name.toUpperCase(), bounds.x + bounds.w / 2, bounds.y + 24, {
        size: 11,
        color: style.color,
        align: 'center',
        baseline: 'middle',
        letterSpacing: 3,
        bold: true,
      });

      ui.text(card.name, bounds.x + bounds.w / 2, bounds.y + 140, {
        size: 21,
        color: PALETTE.ink,
        align: 'center',
        baseline: 'middle',
        bold: true,
      });

      ui.paragraph(card.description, bounds.x + 20, bounds.y + 178, bounds.w - 40, {
        size: 14,
        color: PALETTE.muted,
        align: 'left',
        lineHeight: 20,
      });

      drawSynergyBadge(ui, completes, bounds.x + bounds.w / 2, bounds.y + bounds.h - 66, bounds.w - 24, 'center');

      // Tags along the bottom.
      let tagX = bounds.x + 18;
      const tagY = bounds.y + bounds.h - 46;
      for (const tag of card.tags) {
        const label = tagLabel(tag);
        const w = ui.ctx.measureText(label).width + 18;
        ui.panel(rect(tagX, tagY, w, 20), {
          fill: 'rgba(255,255,255,0.05)',
          border: 'rgba(148,138,118,0.25)',
          radius: 10,
          shadow: false,
        });
        ui.text(label, tagX + w / 2, tagY + 10, {
          size: 11,
          color: PALETTE.muted,
          align: 'center',
          baseline: 'middle',
        });
        tagX += w + 6;
      }

      ui.text(`${i + 1}`, bounds.x + bounds.w / 2, bounds.y + bounds.h - 18, {
        size: 13,
        color: hovered ? style.glow : PALETTE.dim,
        align: 'center',
        baseline: 'middle',
        bold: true,
      });

      if (zone.clicked) result.picked = i;
    });
  } else {
    drawStackedCards(ui, cards, layout.slots, context.stats, (i, clicked) => {
      if (clicked) result.picked = i;
    });
  }

  // Keyboard shortcuts.
  if (input.wasPressed('slot1') && cards.length > 0) result.picked = 0;
  if (input.wasPressed('slot2') && cards.length > 1) result.picked = 1;
  if (input.wasPressed('slot3') && cards.length > 2) result.picked = 2;

  // Reroll: souls always buy one, an ad buys one for free where the market allows it.
  // Side by side where the two 180px buttons fit next to each other; stacked below
  // one another on anything narrower (the same width that stacks the cards above).
  if (context.canReroll) {
    const showAdReroll = context.adReroll !== undefined;
    const sideBySide = showAdReroll && !layout.stacked;
    const soulsRect = sideBySide
      ? rect(contentCenterX - 190, cardsBottom + 22, 180, 42)
      : rect(contentCenterX - 90, cardsBottom + 22, 180, 42);
    const affordable = context.souls >= context.rerollCost;
    if (
      ui.button(soulsRect, t('cardDraft.reroll'), {
        disabled: !affordable,
        sub: t('unit.souls', { n: context.rerollCost }),
        accent: '#9fd7ff',
      })
    ) {
      result.rerolled = true;
    }

    if (context.adReroll) {
      const adRect = sideBySide
        ? rect(contentCenterX + 10, cardsBottom + 22, 180, 42)
        : rect(contentCenterX - 90, cardsBottom + 74, 180, 42);
      const label = context.adReroll.pending ? t('cardDraft.adRerollWatching') : t('cardDraft.adReroll');
      if (
        ui.button(adRect, label, {
          disabled: !context.adReroll.available || context.adReroll.pending,
          accent: PALETTE.gold,
        })
      ) {
        result.adRerolled = true;
      }
    }
  }

  return result;
}

/**
 * Cards stacked full-width, for windows too narrow to hold three side by side.
 *
 * Same information as the wide layout — sigil, rarity, name, description, index —
 * in a row instead of a card. Sizing itself comes from `layoutCardSlots` (see the
 * caller); this only draws each row's content.
 */
function drawStackedCards(
  ui: Ui,
  cards: readonly SkillCard[],
  slots: readonly CardSlot[],
  stats: StatSheet,
  onCard: (index: number, clicked: boolean) => void,
): void {
  cards.forEach((card, i) => {
    const bounds = slots[i]!.bounds;
    const zone = ui.hitZone(bounds);
    const hovered = zone.hovered;
    const style = RARITY[card.rarity];
    const completes = synergiesCompletedBy(stats, card.behaviors);

    ui.panel(bounds, {
      fill: hovered ? 'rgba(30,26,32,0.97)' : 'rgba(16,15,19,0.95)',
      border: completes[0]?.color ?? (hovered ? style.glow : style.color),
      radius: 8,
    });

    const sigilX = bounds.x + 32;
    drawCardSigil(ui, card, sigilX, bounds.y + bounds.h / 2, style.glow, hovered);

    const textX = bounds.x + 62;
    ui.fittedText(card.name, textX, bounds.y + 20, {
      size: 16,
      color: PALETTE.ink,
      baseline: 'middle',
      bold: true,
      maxWidth: bounds.w - (textX - bounds.x) - 70,
    });
    ui.text(style.name.toUpperCase(), bounds.x + bounds.w - 14, bounds.y + 20, {
      size: 10,
      color: style.color,
      align: 'right',
      baseline: 'middle',
      letterSpacing: 2,
      bold: true,
    });

    ui.paragraph(card.description, textX, bounds.y + 40, bounds.w - (textX - bounds.x) - 16, {
      size: 12,
      color: PALETTE.muted,
      lineHeight: 15,
    });

    drawSynergyBadge(ui, completes, textX, bounds.y + bounds.h - 12, bounds.w - (textX - bounds.x) - 40, 'left');

    ui.text(`${i + 1}`, bounds.x + bounds.w - 14, bounds.y + bounds.h - 14, {
      size: 11,
      color: hovered ? style.glow : PALETTE.dim,
      align: 'right',
      baseline: 'middle',
      bold: true,
    });

    onCard(i, zone.clicked);
  });
}

/**
 * The line on a card or mutation whose pick would complete a synergy — named, so
 * the player can plan the pair instead of discovering it by accident.
 */
function drawSynergyBadge(
  ui: Ui,
  completes: readonly SynergyDef[],
  x: number,
  y: number,
  maxWidth: number,
  align: 'left' | 'center',
): void {
  const first = completes[0];
  if (!first) return;
  ui.fittedText(t('cardDraft.synergy', { name: completes.map(synergyName).join(' · ') }).toUpperCase(), x, y, {
    size: 12,
    color: first.color,
    align,
    baseline: 'middle',
    bold: true,
    letterSpacing: 1,
    maxWidth,
  });
}

const SIDEBAR_W = 260;
const SIDEBAR_GAP = 30;
const SIDEBAR_MARGIN = 24;

/** Shifts a rect horizontally — used to slide the card grid right of the sidebar. */
function shiftRect(r: Rect, dx: number): Rect {
  return dx === 0 ? r : rect(r.x + dx, r.y, r.w, r.h);
}

/** The core build stats shown in the draft sidebar, in the same grouping as the build sheet. */
const SIDEBAR_STATS: readonly StatKey[] = [
  'maxHp',
  'armor',
  'dodge',
  'lifesteal',
  'hpRegen',
  'damage',
  'attackSpeed',
  'critChance',
  'critDamage',
  'armorPen',
  'moveSpeed',
  'projectiles',
  'pierce',
  'range',
];

/**
 * Full stat sidebar for the card/mutation draft screens — every core stat as a thin
 * before/after bar, red fill for the current value. When `preview` (the hovered
 * pick's modifiers) touches a stat, its row lights up and a gold ghost segment shows
 * what taking that pick would add, both read against the same `statBarRange` so the
 * two bars stay comparable. Dropped entirely on windows too narrow to fit it — see
 * `showSidebar` at the call site.
 */
function drawStatSidebar(
  ui: Ui,
  stats: StatSheet,
  preview: readonly RawModifier[] | undefined,
  x: number,
  y: number,
  w: number,
  bottom: number,
): void {
  ui.panel(rect(x, y, w, bottom - y), { fill: 'rgba(12,11,15,0.9)' });

  const pad = 18;
  const innerX = x + pad;
  const innerW = w - pad * 2;
  let cy = y + pad + 8;

  ui.heading(t('heading.stats'), innerX, cy, innerW);
  cy += 28;

  const previewValues = preview && preview.length > 0 ? stats.previewWith(preview) : undefined;
  const previewKeys = new Set((preview ?? []).map((m) => m.key));

  const rowH = clamp((bottom - pad - cy) / SIDEBAR_STATS.length, 16, 30);

  for (const key of SIDEBAR_STATS) {
    const before = stats.get(key);
    const after = previewValues?.[key] ?? before;
    const touched = previewKeys.has(key);
    const improved = touched && (LOWER_IS_BETTER.has(key) ? after < before : after > before);

    ui.text(statLabel(key), innerX, cy, {
      size: 11.5,
      color: touched ? PALETTE.ink : PALETTE.muted,
      baseline: 'middle',
    });
    ui.text(
      improved ? `${formatStat(key, before)} → ${formatStat(key, after)}` : formatStat(key, before),
      innerX + innerW,
      cy,
      {
        size: 11.5,
        color: improved ? PALETTE.good : PALETTE.dim,
        align: 'right',
        baseline: 'middle',
        bold: improved,
      },
    );

    const range = statBarRange(key, Math.max(before, after));
    const beforeFrac = statBarFraction(before, range);
    const afterFrac = statBarFraction(after, range);
    ui.bar(rect(innerX, cy + 9, innerW, 5), Math.min(beforeFrac, afterFrac), {
      color: touched ? PALETTE.blood : 'rgba(168,35,42,0.55)',
      background: 'rgba(0,0,0,0.5)',
      ghost: Math.max(beforeFrac, afterFrac),
      ghostColor: PALETTE.gold,
      border: false,
      radius: 2,
    });

    cy += rowH;
  }
}

/** A generated glyph for each card, so cards are distinguishable at a glance. */
function drawCardSigil(
  ui: Ui,
  card: SkillCard,
  cx: number,
  cy: number,
  color: string,
  hovered: boolean,
): void {
  const ctx = ui.ctx;
  // Hash the id into a stable shape so the same card always looks the same.
  let hash = 0;
  for (let i = 0; i < card.id.length; i++) hash = (hash * 31 + card.id.charCodeAt(i)) >>> 0;

  // At least five points: three or four read as a bare triangle/diamond rather
  // than a sigil, and the cards look unfinished next to their neighbours.
  const spokes = 5 + (hash % 5);
  // Outer is always well clear of inner; when the two converge the "star" collapses
  // into a flat polygon and every card starts to look the same.
  const inner = 11 + (hash % 6);
  const outer = inner * (1.9 + ((hash >> 4) % 5) * 0.18);
  const twist = ((hash >> 6) % 100) / 100;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = hovered ? 1 : 0.75;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;

  ctx.beginPath();
  for (let i = 0; i <= spokes * 2; i++) {
    const a = (i / (spokes * 2)) * TAU - Math.PI / 2;
    const r = i % 2 === 0 ? outer : inner;
    const px = Math.cos(a + twist) * r;
    const py = Math.sin(a + twist) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();

  ctx.globalAlpha = hovered ? 0.35 : 0.18;
  ctx.fillStyle = color;
  ctx.fill();

  ctx.restore();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

// ---------------------------------------------------------------------------

/** Evolution screen — same shape as the card draft but heavier in tone. */
export function drawMutationSelect(
  ui: Ui,
  input: Input,
  mutations: readonly Mutation[],
  stats: StatSheet,
): number {
  ui.scrim(0.88);

  ui.fittedText(t('evolution.title'), ui.width / 2, 84, {
    size: 34,
    color: '#b06cff',
    align: 'center',
    baseline: 'middle',
    letterSpacing: 12,
    maxWidth: ui.width - 48,
  });
  ui.fittedText(t('evolution.subtitle'), ui.width / 2, 120, {
    size: 14,
    color: PALETTE.muted,
    align: 'center',
    baseline: 'middle',
    italic: true,
    maxWidth: ui.width - 48,
  });

  let picked = -1;

  const fullWidth = ui.width;
  const sidebarReserved = SIDEBAR_W + SIDEBAR_GAP + SIDEBAR_MARGIN;
  const showSidebar = fullWidth >= sidebarReserved + 640;
  if (showSidebar) ui.width = fullWidth - sidebarReserved;

  // Same overflow as the card draft, same fix: below this width three cards can't
  // stay wide enough to read, so they stack into one column instead.
  const layout = layoutCardSlots(ui, mutations.length, {
    stackedBreakpoint: 640,
    grid: { minW: 140, maxW: 300, sideMargin: 140, minH: 180, maxH: 300, heightMargin: 320, gap: 28, centerOffset: 20 },
    stacked: { margin: 20, gap: 10, top: 150, minRowH: 84, maxRowH: 150, bottomMargin: 50 },
  });
  ui.width = fullWidth;

  const contentOffsetX = showSidebar && !layout.stacked ? sidebarReserved : 0;

  let hoveredMutation: Mutation | undefined;
  if (!layout.stacked) {
    for (let i = 0; i < mutations.length; i++) {
      if (ui.isHovered(shiftRect(layout.slots[i]!.bounds, contentOffsetX))) {
        hoveredMutation = mutations[i];
        break;
      }
    }
  }
  if (contentOffsetX > 0) {
    drawStatSidebar(ui, stats, hoveredMutation?.modifiers, SIDEBAR_MARGIN, 150, SIDEBAR_W, ui.height - 40);
  }

  if (layout.stacked) {
    mutations.forEach((mutation, i) => {
      const bounds = layout.slots[i]!.bounds;
      const zone = ui.hitZone(bounds);
      const hovered = zone.hovered;
      const completes = synergiesCompletedBy(stats, mutation.behaviors);

      ui.panel(bounds, {
        fill: hovered ? 'rgba(34,24,42,0.97)' : 'rgba(18,14,22,0.95)',
        border: completes[0]?.color ?? (hovered ? '#d4a8ff' : '#6b3fa0'),
        radius: 8,
      });
      drawSynergyBadge(ui, completes, bounds.x + 18, bounds.y + bounds.h - 12, bounds.w - 36, 'left');

      ui.fittedText(mutation.name, bounds.x + 18, bounds.y + 22, {
        size: 17,
        color: '#e0ccff',
        baseline: 'middle',
        bold: true,
        maxWidth: bounds.w - 50,
      });

      ui.paragraph(mutation.description, bounds.x + 18, bounds.y + 44, bounds.w - 36, {
        size: 12.5,
        color: PALETTE.muted,
        lineHeight: 16,
      });

      ui.text(`${i + 1}`, bounds.x + bounds.w - 14, bounds.y + 20, {
        size: 12,
        color: hovered ? '#d4a8ff' : PALETTE.dim,
        align: 'right',
        baseline: 'middle',
        bold: true,
      });

      if (zone.clicked) picked = i;
    });
  } else {
    mutations.forEach((mutation, i) => {
      const slotBounds = shiftRect(layout.slots[i]!.bounds, contentOffsetX);
      const zone = ui.hitZone(slotBounds);
      const hovered = zone.hovered;
      const bounds = rect(slotBounds.x, slotBounds.y - (hovered ? 8 : 0), slotBounds.w, slotBounds.h);
      const completes = synergiesCompletedBy(stats, mutation.behaviors);

      ui.panel(bounds, {
        fill: hovered ? 'rgba(34,24,42,0.97)' : 'rgba(18,14,22,0.95)',
        border: completes[0]?.color ?? (hovered ? '#d4a8ff' : '#6b3fa0'),
        radius: 8,
      });
      drawSynergyBadge(ui, completes, bounds.x + bounds.w / 2, bounds.y + bounds.h - 48, bounds.w - 24, 'center');

      ui.text(mutation.name, bounds.x + bounds.w / 2, bounds.y + 46, {
        size: 22,
        color: '#e0ccff',
        align: 'center',
        baseline: 'middle',
        bold: true,
      });

      ui.paragraph(mutation.description, bounds.x + 22, bounds.y + 92, bounds.w - 44, {
        size: 14,
        color: PALETTE.muted,
        lineHeight: 21,
      });

      ui.text(`${i + 1}`, bounds.x + bounds.w / 2, bounds.y + bounds.h - 22, {
        size: 13,
        color: hovered ? '#d4a8ff' : PALETTE.dim,
        align: 'center',
        baseline: 'middle',
        bold: true,
      });

      if (zone.clicked) picked = i;
    });
  }

  if (input.wasPressed('slot1') && mutations.length > 0) picked = 0;
  if (input.wasPressed('slot2') && mutations.length > 1) picked = 1;
  if (input.wasPressed('slot3') && mutations.length > 2) picked = 2;

  return picked;
}

// ---------------------------------------------------------------------------

export type ResultsAction = 'none' | 'again' | 'menu' | 'double' | 'submit' | 'board' | 'share';

/** A daily run's place on the board: not offered, offered, on its way, in, or failed. */
export interface BoardSubmitState {
  phase: 'none' | 'offer' | 'sending' | 'sent' | 'failed';
  /** Once sent: where the run landed, out of how many. */
  rank: number | null;
  total: number;
}

/** The results screen's ad offer: not offered, on offer, waiting on the ad, paid. */
export type DoubleSoulsState = 'none' | 'offer' | 'watching' | 'done';

/** Persisted between frames so scrolling the narrow report survives a redraw. */
export interface ResultsView {
  scroll: number;
  /** Narrow layout only: whether the full tables have been opened from the headline. */
  expanded: boolean;
}

export function newResultsView(): ResultsView {
  return { scroll: 0, expanded: false };
}

/** Below this, three columns no longer have enough width each to read comfortably. */
const RESULTS_STACK_WIDTH = 720;

/**
 * End-of-run report.
 *
 * Three columns on a wide window: the headline numbers, how you dealt damage, and
 * what the run consisted of. Below `RESULTS_STACK_WIDTH` there isn't room for three,
 * so they stack into one scrollable column instead — same content, read top to
 * bottom. Everything the tracker recorded surfaces somewhere here either way.
 */
export function drawResults(
  ui: Ui,
  input: Input,
  tracker: RunStats,
  soulsEarned: number,
  meta: MetaProgress,
  context: {
    daily: boolean;
    earned: readonly AchievementDef[];
    /** Set only for a Horde run — swaps the "N settlements" copy for wave/level wording. */
    horde?: { level: number; wave: number; newRecord?: boolean; endless?: boolean; seconds?: number };
    /** Set only for a boss rush: bosses felled out of how many. */
    bossRush?: { defeated: number; total: number; newRecord?: boolean };
    /** The rung the run was played on, and the rung its victory opened, if any. */
    ascension?: { level: number; opened: number | null };
    doubleSouls?: DoubleSoulsState;
    /** Daily quests this run completed. */
    quests?: readonly QuestDef[];
    /** The name this run earned. */
    epithet?: string;
    /** A friend's run this one was played against: their kills and yours. */
    challenge?: { theirs: number; yours: number };
    /** Nights in a row, when this run was the day's first: the count and what it paid. */
    streak?: { count: number; reward: number };
    /** The daily board offer, for a daily run. */
    board?: BoardSubmitState;
    /** What the souls on hand are saving up for — the reason for one more run. */
    goal?: UnlockGoal | null;
  } = { daily: false, earned: [] },
  view: ResultsView = newResultsView(),
): ResultsAction {
  ui.scrim(0.93);
  let boardAction: ResultsAction = 'none';

  // Trials and quests share the one strip: both are "the run also paid for this".
  const rewards: RunReward[] = [
    ...context.earned.map((def) => ({ name: achievementName(def), reward: def.reward })),
    ...(context.quests ?? []).map((q) => ({ name: t('quests.done', { name: t(`quest.${q.measure}`, { n: q.target }) }), reward: q.reward })),
    ...(context.streak && context.streak.reward > 0
      ? [{ name: t('streak.reward', { n: context.streak.count }), reward: context.streak.reward }]
      : []),
  ];

  const victory = tracker.outcome === 'victory';
  const title =
    victory && context.horde
      ? t('results.hordeVictoryTitle')
      : victory && context.bossRush
        ? t('results.bossRushVictoryTitle')
        : victory
          ? t('results.victoryTitle')
          : t('results.defeatTitle');
  const accent = victory ? PALETTE.gold : PALETTE.blood;

  ui.fittedText(title, ui.width / 2, 56, {
    size: 32,
    color: accent,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 9,
    maxWidth: ui.width - 48,
  });

  const killer = tracker.killedBy || t('results.unknown');
  const subtitle = context.bossRush
    ? victory
      ? t('results.bossRushVictorySubtitle', { time: formatTime(tracker.elapsed) })
      : t('results.bossRushDefeatSubtitle', { killer, n: context.bossRush.defeated, total: context.bossRush.total })
    : context.horde?.endless
      ? t('results.hordeEndlessSubtitle', { time: formatTime(context.horde.seconds ?? 0), wave: context.horde.wave })
      : context.horde
    ? victory
      ? t('results.hordeVictorySubtitle', { waves: context.horde.wave, level: context.horde.level })
      : t('results.hordeDefeatSubtitle', { killer: tracker.killedBy || t('results.unknown'), wave: context.horde.wave })
    : victory
      ? t('results.victorySubtitle', { n: tracker.roomsCleared })
      : t('results.defeatSubtitle', { killer: tracker.killedBy || t('results.unknown'), room: tracker.roomsCleared + 1 });
  ui.fittedText(subtitle, ui.width / 2, 88, {
    size: 14,
    color: PALETTE.muted,
    align: 'center',
    baseline: 'middle',
    italic: true,
    maxWidth: ui.width - 48,
  });

  // The seed, so a run worth talking about can be handed to someone else — except
  // after a Horde personal best, which is the news worth that line instead.
  const opened = context.ascension?.opened ?? null;
  if (opened !== null) {
    ui.fittedText(t('results.ascensionOpened', { level: opened }), ui.width / 2, 108, {
      size: 13,
      color: PALETTE.gold,
      align: 'center',
      baseline: 'middle',
      bold: true,
      letterSpacing: 2,
      maxWidth: ui.width - 48,
    });
  } else if (context.bossRush?.newRecord) {
    ui.fittedText(t('results.bossRushRecord'), ui.width / 2, 108, {
      size: 13,
      color: PALETTE.gold,
      align: 'center',
      baseline: 'middle',
      bold: true,
      letterSpacing: 2,
      maxWidth: ui.width - 48,
    });
  } else if (context.horde?.newRecord && !(context.horde.endless && context.board && context.board.phase !== 'none')) {
    ui.fittedText(t(context.horde.endless ? 'results.hordeEndlessRecord' : 'results.hordeRecord', { level: context.horde.level }), ui.width / 2, 108, {
      size: 13,
      color: PALETTE.gold,
      align: 'center',
      baseline: 'middle',
      bold: true,
      letterSpacing: 2,
      maxWidth: ui.width - 48,
    });
  } else if (context.board && context.board.phase !== 'none') {
    // A daily's line is its way onto the board instead of its seed — the seed is
    // the same for everyone today, the rank is the news.
    const b = context.board;
    const label =
      b.phase === 'offer'
        ? t(context.horde?.endless ? 'results.boardSubmitHorde' : 'results.boardSubmit')
        : b.phase === 'sending'
          ? t('results.boardSending')
          : b.phase === 'failed'
            ? t('results.boardFailed')
            : b.rank !== null
              ? t('results.boardRank', { rank: b.rank, total: b.total })
              : t(context.horde?.endless ? 'results.boardOpenHorde' : 'results.boardOpen');
    const bw = Math.min(340, ui.width - 40);
    if (
      ui.button(rect(ui.width / 2 - bw / 2, 96, bw, 26), label, {
        accent: '#8fd6a8',
        size: 12,
        disabled: b.phase === 'sending',
      })
    ) {
      boardAction = b.phase === 'sent' ? 'board' : 'submit';
    }
  } else if (context.challenge) {
    // Against a friend's postcard: the score that matters is theirs.
    const verdict = challengeVerdict(context.challenge.theirs, context.challenge.yours);
    ui.fittedText(
      t(`challenge.result.${verdict}`, { theirs: context.challenge.theirs, yours: context.challenge.yours }),
      ui.width / 2,
      108,
      {
        size: 13,
        color: verdict === 'won' ? '#8fd6a8' : verdict === 'tied' ? PALETTE.gold : '#e0464e',
        align: 'center',
        baseline: 'middle',
        bold: true,
        maxWidth: ui.width - 48,
      },
    );
  } else {
    const seedText = context.daily
      ? t('results.dailySeed', { seed: seedLabel(tracker.seed) })
      : tracker.ascension > 0
        ? t('results.seedAscension', { seed: seedLabel(tracker.seed), level: tracker.ascension })
        : t('results.seed', { seed: seedLabel(tracker.seed) });
    // The name the run earned leads the line: it is the one thing on this screen
    // that says what kind of monster this was, not how much of one.
    ui.fittedText(
      context.epithet ? `${t('results.epithet', { name: context.epithet })} · ${seedText}` : seedText,
      ui.width / 2,
      108,
      {
        size: 12,
        color: context.epithet ? PALETTE.gold : context.daily ? '#8fd6a8' : PALETTE.dim,
        align: 'center',
        baseline: 'middle',
        letterSpacing: 1,
        maxWidth: ui.width - 48,
      },
    );
  }

  let top = 124;
  if (context.goal) {
    const goalW = Math.min(560, ui.width - 40);
    drawGoalStrip(ui, context.goal, rect(ui.width / 2 - goalW / 2, top, goalW, 46));
    top += 56;
  }
  // The ad offer takes a row of its own above the two buttons, and the report
  // above gives up that much height rather than running under it.
  const offer = context.doubleSouls ?? 'none';
  const offerH = offer === 'none' ? 0 : 50;
  const buttonY = ui.height - 62 - offerH;

  if (ui.width >= RESULTS_STACK_WIDTH) {
    const margin = 40;
    const columnGap = 24;
    const columnW = (ui.width - margin * 2 - columnGap * 2) / 3;
    // Freshly earned trials claim a strip above the buttons; the columns give it up.
    const stripH = rewards.length > 0 ? 40 : 0;
    const bodyH = ui.height - top - 96 - stripH - offerH;

    drawResultsOverview(ui, tracker, soulsEarned, rect(margin, top, columnW, bodyH));
    drawResultsDamage(ui, tracker, rect(margin + columnW + columnGap, top, columnW, bodyH));
    drawResultsRun(ui, tracker, rect(margin + (columnW + columnGap) * 2, top, columnW, bodyH));

    if (stripH > 0) {
      drawEarnedTrials(ui, rewards, rect(margin, top + bodyH + 4, ui.width - margin * 2, stripH - 8));
    }
  } else {
    drawResultsStacked(ui, input, tracker, soulsEarned, rewards, view, top, buttonY - 24);
  }

  let action: ResultsAction = boardAction;

  if (offer !== 'none') {
    const offerW = Math.min(410, ui.width - 32);
    const offerRect = rect(ui.width / 2 - offerW / 2, ui.height - 62 - 2, offerW, 42);
    if (offer === 'done') {
      ui.fittedText(t('results.doubled', { n: Math.floor(soulsEarned) }), ui.width / 2, offerRect.y + 21, {
        size: 14, color: '#9fd7ff', align: 'center', baseline: 'middle', bold: true, maxWidth: offerW,
      });
    } else if (
      ui.button(offerRect, offer === 'watching' ? t('results.doubleWaiting') : t('results.double', { n: Math.floor(soulsEarned) }), {
        accent: '#9fd7ff',
        disabled: offer === 'watching',
      })
    ) {
      action = 'double';
    }
  }

  if (ui.button(rect(ui.width / 2 - 210, buttonY, 200, 46), t('results.again'), { accent: PALETTE.gold })) {
    action = 'again';
  }
  // Small and out of the way, above the verdict: the run is the point of this screen,
  // sending it to someone is an afterthought for whoever wants it.
  if (ui.button(rect(ui.width - 118, 6, 108, 28), t('results.share'), { accent: PALETTE.muted, size: 12 })) {
    action = 'share';
  }
  if (ui.button(rect(ui.width / 2 + 10, buttonY, 200, 46), t('results.toLair'), { accent: '#9fd7ff' })) {
    action = 'menu';
  }

  ui.text(
    t('results.totalSouls', { n: Math.floor(meta.souls) }),
    ui.width / 2,
    ui.height - 18,
    { size: 12, color: PALETTE.dim, align: 'center', baseline: 'middle' },
  );

  return action;
}

/**
 * What the player's souls are saving up for: the cheapest thing in the lair they do
 * not own, with a bar toward its price.
 *
 * It sits right under the verdict because a death is the one moment someone is asking
 * "was that worth it?" — and "you are a third of the way to X" is a reason to answer
 * yes with another run. Once the goal is within reach the bar is full and the line
 * says so: the next action is the shop, not the grind.
 */
function drawGoalStrip(ui: Ui, goal: UnlockGoal, bounds: ReturnType<typeof rect>): void {
  const accent = goal.affordable ? PALETTE.gold : '#9fd7ff';
  ui.panel(bounds, { fill: 'rgba(14,16,22,0.9)', border: goal.affordable ? PALETTE.borderStrong : 'rgba(95,160,210,0.4)', radius: 6, shadow: false });

  const name = unlockName(goal.unlock);
  const label = goal.affordable ? t('results.goalReady', { name }) : t('results.goalNext', { name });
  const countW = ui.text(`${goal.have} / ${goal.price}`, bounds.x + bounds.w - 14, bounds.y + 15, {
    size: 13,
    color: accent,
    align: 'right',
    baseline: 'middle',
    bold: true,
  });
  ui.fittedText(label, bounds.x + 14, bounds.y + 15, {
    size: 14,
    color: PALETTE.ink,
    baseline: 'middle',
    bold: true,
    maxWidth: Math.max(40, bounds.w - countW - 40),
    minScale: 0.7,
  });
  ui.bar(rect(bounds.x + 14, bounds.y + 30, bounds.w - 28, 8), goal.fraction, { color: accent, radius: 3 });
}

/** The four numbers that matter, big, in place of the full tables on a narrow screen. */
function drawResultsHeadline(
  ui: Ui,
  tracker: RunStats,
  soulsEarned: number,
  bounds: ReturnType<typeof rect>,
): number {
  const gap = 10;
  const cellW = (bounds.w - gap) / 2;
  const cellH = 66;
  const cells: Array<[string, string, string]> = [
    [t('resultStat.killedHumans'), `${tracker.totalKills}`, PALETTE.ink],
    [t('resultStat.roomsCleared'), `${tracker.roomsCleared}`, PALETTE.ink],
    [t('resultStat.time'), formatTime(tracker.elapsed), PALETTE.ink],
    [t('resultStat.soulsCollected'), `${Math.floor(soulsEarned)}`, '#9fd7ff'],
  ];
  cells.forEach(([label, value, color], i) => {
    const cell = rect(bounds.x + (i % 2) * (cellW + gap), bounds.y + Math.floor(i / 2) * (cellH + gap), cellW, cellH);
    ui.panel(cell, { fill: 'rgba(12,11,15,0.85)', radius: 6, shadow: false });
    ui.text(value, cell.x + cell.w / 2, cell.y + 26, { size: 26, color, align: 'center', baseline: 'middle', bold: true });
    ui.fittedText(label, cell.x + cell.w / 2, cell.y + 50, {
      size: 11,
      color: PALETTE.muted,
      align: 'center',
      baseline: 'middle',
      maxWidth: cell.w - 12,
      minScale: 0.7,
    });
  });
  return cellH * 2 + gap;
}

/**
 * The narrow layout: one scrollable column instead of three side by side.
 *
 * The three section functions already know how to draw at any width; what they
 * don't know is how tall they turned out, since that depends on how many kill types,
 * skills and rooms this particular run produced. They now return it, which is what
 * makes stacking them possible without either guessing a height or measuring twice.
 */
function drawResultsStacked(
  ui: Ui,
  input: Input,
  tracker: RunStats,
  soulsEarned: number,
  rewards: readonly RunReward[],
  view: ResultsView,
  viewTop: number,
  viewBottomIn: number,
): void {
  const margin = 20;
  const x = margin;
  const w = ui.width - margin * 2;
  const ctx = ui.ctx;

  // Freshly earned trials get a fixed strip just above the scroll area rather than
  // scrolling with it — it is the one thing on this screen worth seeing without
  // having to go looking for it.
  const stripH = rewards.length > 0 ? 40 : 0;
  const viewBottom = viewBottomIn - stripH;
  const viewH = Math.max(60, viewBottom - viewTop);
  const gap = 16;

  // Three tables of figures are the wrong first thing to put in front of a thumb: the
  // four numbers that say how the run went, and a door to the rest for whoever wants it.
  if (!view.expanded) {
    const headlineH = drawResultsHeadline(ui, tracker, soulsEarned, rect(x, viewTop, w, 0));
    const detailsW = Math.min(220, w);
    if (
      ui.button(rect(ui.width / 2 - detailsW / 2, viewTop + headlineH + 14, detailsW, 38), t('results.details'), {
        accent: PALETTE.muted,
        size: 14,
      })
    ) {
      view.expanded = true;
      view.scroll = 0;
    }
    if (stripH > 0) {
      drawEarnedTrials(ui, rewards, rect(margin, viewBottomIn - stripH + 6, w, stripH - 6));
    }
    return;
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, viewTop, ui.width, viewH);
  ctx.clip();

  let cursorY = viewTop - view.scroll;
  const h1 = drawResultsOverview(ui, tracker, soulsEarned, rect(x, cursorY, w, 0), { panel: false });
  cursorY += h1 + gap;
  const h2 = drawResultsDamage(ui, tracker, rect(x, cursorY, w, 0), { panel: false });
  cursorY += h2 + gap;
  const h3 = drawResultsRun(ui, tracker, rect(x, cursorY, w, 0), { panel: false });
  cursorY += h3;

  ctx.restore();

  const totalHeight = h1 + gap + h2 + gap + h3;
  const maxScroll = Math.max(0, totalHeight - viewH);

  // Sign only, like the lair's grid: a mouse wheel and a converted touch-drag report
  // wildly different magnitudes for "one step", so only the direction is trustworthy.
  if (input.wheel !== 0) view.scroll += (input.wheel > 0 ? 1 : -1) * 72;
  view.scroll = clamp(view.scroll, 0, maxScroll);

  if (maxScroll > 0) {
    const thumbH = Math.max(24, (viewH * viewH) / totalHeight);
    const thumbY = viewTop + (viewH - thumbH) * (view.scroll / maxScroll);
    ctx.fillStyle = 'rgba(148,138,118,0.18)';
    ctx.fillRect(ui.width - 9, viewTop, 4, viewH);
    ctx.fillStyle = 'rgba(216,161,58,0.6)';
    ctx.fillRect(ui.width - 9, thumbY, 4, thumbH);
  }

  if (stripH > 0) {
    drawEarnedTrials(ui, rewards, rect(margin, viewBottomIn - stripH + 6, w, stripH - 6));
  }
}

/**
 * Trials earned by the run that just ended.
 *
 * One line, listing as many as fit and counting the rest — the report behind it is
 * the point of the screen, and a wall of gold banners would bury it.
 */
/** Something the run paid for besides its souls: a trial earned, a quest met. */
export interface RunReward {
  name: string;
  reward: number;
}

function drawEarnedTrials(
  ui: Ui,
  earned: readonly RunReward[],
  bounds: ReturnType<typeof rect>,
): void {
  ui.panel(bounds, { fill: 'rgba(28,23,12,0.9)', border: PALETTE.borderStrong, radius: 5, shadow: false });

  const shown = earned.slice(0, 3);
  const rest = earned.length - shown.length;
  const souls = earned.reduce((sum, def) => sum + def.reward, 0);

  const label = shown.map((r) => r.name).join(' · ');
  const suffix = rest > 0 ? t('trials.andMore', { n: rest }) : '';
  const midY = bounds.y + bounds.h / 2;

  // The side labels are measured rather than assumed, so the middle text gets
  // whatever is actually left over instead of a margin sized for a wide desktop
  // panel — on a narrow one that fixed margin used to eat the entire strip.
  const leftW = ui.text(t('trials.newlyEarned'), bounds.x + 16, midY, {
    size: 12,
    color: PALETTE.gold,
    baseline: 'middle',
    letterSpacing: 2,
    bold: true,
  });
  const rightW = ui.text(t('trials.reward', { n: souls }), bounds.x + bounds.w - 16, midY, {
    size: 14,
    color: '#cfeaff',
    align: 'right',
    baseline: 'middle',
    bold: true,
  });

  // On a phone the two side labels leave a sliver in the middle, and the names used to
  // be squeezed into it at a few pixels high, unreadable and on top of the heading. With
  // no room for them they are left out: the strip still says a trial was earned and what
  // it paid, and the Trials screen has the names.
  const middleW = bounds.w - leftW - rightW - 64;
  if (middleW >= 110) {
    ui.fittedText(`${label}${suffix}`, bounds.x + bounds.w / 2, midY, {
      size: 14,
      color: PALETTE.ink,
      align: 'center',
      baseline: 'middle',
      maxWidth: middleW,
      minScale: 0.7,
    });
  }
}

/**
 * One results column.
 *
 * Returns the height it actually drew, in pixels from `bounds.y` — the desktop
 * three-column layout ignores it (columns share one fixed height there), but the
 * narrow stacked layout needs it to know where the next section starts, since none
 * of these row counts are known outside the function that draws them.
 */
function drawResultsOverview(
  ui: Ui,
  tracker: RunStats,
  soulsEarned: number,
  bounds: ReturnType<typeof rect>,
  options: { panel?: boolean } = {},
): number {
  if (options.panel !== false) ui.panel(bounds, { fill: 'rgba(12,11,15,0.85)' });
  // A fixed-height column, unlike the narrow stacked layout (bounds.h === 0 there,
  // measured rather than clipped): a run with enough threats or a long survival
  // streak can outgrow the column, and unclipped text used to run straight through
  // the earned-trials banner below it instead of stopping at the column's edge.
  const clipped = bounds.h > 0;
  if (clipped) {
    ui.ctx.save();
    ui.ctx.beginPath();
    ui.ctx.rect(bounds.x, bounds.y, bounds.w, bounds.h);
    ui.ctx.clip();
  }
  const x = bounds.x + 20;
  const w = bounds.w - 40;
  let y = bounds.y + 28;

  ui.heading(t('heading.summary'), x, y, w);
  y += 26;

  const rows: Array<[string, string, string?]> = [
    [t('resultStat.killedHumans'), `${tracker.totalKills}`],
    [t('resultStat.roomsCleared'), `${tracker.roomsCleared}`],
    [t('resultStat.buildingsDestroyed'), `${tracker.buildingsDestroyed}`],
    [t('resultStat.time'), formatTime(tracker.elapsed)],
    [t('resultStat.soulsCollected'), `${Math.floor(soulsEarned)}`, '#9fd7ff'],
    [t('resultStat.killsPerMinute'), tracker.killsPerMinute.toFixed(1)],
    [t('resultStat.bestStreak'), `${tracker.bestKillStreak}`],
    [t('resultStat.perfectRooms'), `${tracker.perfectRooms}`],
  ];

  for (const [label, value, color] of rows) {
    ui.statRow(label, value, x, y, w, { color: color ?? PALETTE.ink });
    y += 22;
  }

  y += 14;
  ui.heading(t('heading.survival'), x, y, w);
  y += 26;

  const survival: Array<[string, string]> = [
    [t('resultStat.damageTaken'), formatNumber(tracker.totalDamageTaken)],
    [t('resultStat.timesHit'), `${tracker.timesHit}`],
    [t('resultStat.dodges'), `${tracker.dodgesPerformed}`],
    [t('resultStat.healed'), formatNumber(tracker.healingReceived)],
    [t('resultStat.lifestealHealed'), formatNumber(tracker.lifestealHealing)],
    [t('resultStat.lowestHealth'), `${(tracker.lowestHealthFraction * 100).toFixed(0)}%`],
    [t('resultStat.closeCalls'), `${tracker.closeCalls}`],
    [t('resultStat.dashesUsed'), `${tracker.dashesUsed}`],
  ];

  for (const [label, value] of survival) {
    ui.statRow(label, value, x, y, w, {});
    y += 22;
  }

  y += 10;
  ui.heading(t('heading.threats'), x, y, w);
  y += 24;

  for (const threat of tracker.topThreats.slice(0, 4)) {
    ui.statRow(threat.label, formatNumber(threat.damage), x, y, w, { color: PALETTE.bad, size: 13 });
    y += 20;
  }

  if (clipped) ui.ctx.restore();
  return y - bounds.y;
}

function drawResultsDamage(
  ui: Ui,
  tracker: RunStats,
  bounds: ReturnType<typeof rect>,
  options: { panel?: boolean } = {},
): number {
  if (options.panel !== false) ui.panel(bounds, { fill: 'rgba(12,11,15,0.85)' });
  const clipped = bounds.h > 0;
  if (clipped) {
    ui.ctx.save();
    ui.ctx.beginPath();
    ui.ctx.rect(bounds.x, bounds.y, bounds.w, bounds.h);
    ui.ctx.clip();
  }
  const x = bounds.x + 20;
  const w = bounds.w - 40;
  let y = bounds.y + 28;

  ui.heading(t('heading.damage'), x, y, w);
  y += 26;

  const damageRows: Array<[string, string]> = [
    [t('resultStat.totalDealt'), formatNumber(tracker.totalDamageDealt)],
    [t('resultStat.avgDps'), formatNumber(tracker.averageDps)],
    [t('resultStat.peakDps'), formatNumber(tracker.peakDps)],
    [t('resultStat.biggestHit'), formatNumber(tracker.largestHit)],
    [t('resultStat.source'), tracker.largestHitSource],
    [t('resultStat.crit'), `${(tracker.critRate * 100).toFixed(0)}%`],
    [t('resultStat.accuracy'), `${(tracker.accuracy * 100).toFixed(0)}%`],
    [t('resultStat.overkill'), formatNumber(tracker.totalOverkill)],
  ];

  for (const [label, value] of damageRows) {
    ui.statRow(label, value, x, y, w, {});
    y += 22;
  }

  y += 14;
  ui.heading(t('heading.byType'), x, y, w);
  y += 22;

  const segments = DAMAGE_TYPES.filter((t) => tracker.damageDealtByType[t] > 0).map((t) => ({
    value: tracker.damageDealtByType[t],
    color: DAMAGE_INFO[t].color,
    type: t,
  }));

  ui.stackedBar(rect(x, y, w, 12), segments);
  y += 24;

  for (const segment of segments.sort((a, b) => b.value - a.value)) {
    const share = tracker.totalDamageDealt > 0 ? segment.value / tracker.totalDamageDealt : 0;
    ui.swatch(x + 5, y, segment.color, 4);
    ui.text(DAMAGE_INFO[segment.type].name, x + 16, y, {
      size: 13,
      color: PALETTE.muted,
      baseline: 'middle',
    });
    ui.text(`${formatNumber(segment.value)}  ${(share * 100).toFixed(0)}%`, x + w, y, {
      size: 13,
      color: segment.color,
      align: 'right',
      baseline: 'middle',
      bold: true,
    });
    y += 20;
  }

  y += 12;
  ui.heading(t('heading.dpsOverTime'), x, y, w);
  y += 18;
  ui.lineChart(rect(x, y, w, 76), tracker.dpsSeries.map((s) => s.damage));
  y += 92;

  ui.heading(t('heading.sources'), x, y, w);
  y += 22;
  for (const source of tracker.topDamageSources.slice(0, 5)) {
    ui.statRow(source.label, formatNumber(source.damage), x, y, w, { size: 13 });
    y += 19;
  }

  if (clipped) ui.ctx.restore();
  return y - bounds.y;
}

function drawResultsRun(
  ui: Ui,
  tracker: RunStats,
  bounds: ReturnType<typeof rect>,
  options: { panel?: boolean } = {},
): number {
  const synergies = tracker.synergiesFormed.map(getSynergy).filter((d): d is SynergyDef => d !== undefined);
  if (options.panel !== false) ui.panel(bounds, { fill: 'rgba(12,11,15,0.85)' });
  const clipped = bounds.h > 0;
  if (clipped) {
    ui.ctx.save();
    ui.ctx.beginPath();
    ui.ctx.rect(bounds.x, bounds.y, bounds.w, bounds.h);
    ui.ctx.clip();
  }
  const x = bounds.x + 20;
  const w = bounds.w - 40;
  let y = bounds.y + 28;

  // Synergies first: they are what made this build this build.
  if (synergies.length > 0) {
    ui.heading(t('heading.synergies'), x, y, w);
    y += 22;
    for (const def of synergies) {
      ui.text(synergyName(def), x, y, { size: 13, color: def.color, baseline: 'middle', bold: true, maxWidth: w });
      y += 19;
    }
    y += 14;
  }

  ui.heading(t('heading.victims'), x, y, w);
  y += 24;

  const kills = tracker.killList.slice(0, 8);
  const maxKills = kills[0]?.count ?? 1;
  for (const kill of kills) {
    // Inline bar behind the row conveys proportion without a second chart.
    const ctx = ui.ctx;
    ctx.fillStyle = 'rgba(168,35,42,0.18)';
    ctx.fillRect(x, y - 8, w * (kill.count / maxKills), 16);

    ui.statRow(kill.name, `${kill.count}`, x + 4, y, w - 8, { size: 13 });
    y += 20;
  }

  y += 14;
  ui.heading(t('heading.skills'), x, y, w);
  y += 22;

  const skillCounts = new Map<string, { name: string; rarity: string; count: number }>();
  for (const skill of tracker.skillsTaken) {
    const entry = skillCounts.get(skill.id);
    if (entry) entry.count++;
    else skillCounts.set(skill.id, { name: skill.name, rarity: skill.rarity, count: 1 });
  }

  for (const entry of [...skillCounts.values()].slice(0, 10)) {
    const color = RARITY[entry.rarity as keyof typeof RARITY]?.color ?? PALETTE.ink;
    ui.statRow(entry.name, entry.count > 1 ? `×${entry.count}` : '•', x, y, w, {
      size: 13,
      color,
    });
    y += 19;
  }

  if (tracker.mutationsTaken.length > 0) {
    y += 12;
    ui.heading(t('heading.form'), x, y, w);
    y += 22;
    for (const mutation of tracker.mutationsTaken) {
      ui.statRow(mutation.name, t('buildSheet.roomShort', { n: mutation.room + 1 }), x, y, w, {
        size: 13,
        color: '#c9a0ff',
      });
      y += 19;
    }
  }

  y += 12;
  ui.heading(t('heading.rooms'), x, y, w);
  y += 22;

  const fastest = tracker.fastestRoom;
  for (const room of tracker.rooms.slice(-8)) {
    const label = `${room.index + 1}. ${room.name}`;
    const color = room.perfect ? PALETTE.good : room === fastest ? PALETTE.gold : PALETTE.ink;
    ui.statRow(label, formatTime(room.duration), x, y, w, { size: 12, color });
    y += 18;
  }

  if (clipped) ui.ctx.restore();
  return y - bounds.y;
}

// ---------------------------------------------------------------------------

export type MenuAction =
  | 'none'
  | 'start'
  | 'resume'
  | 'daily'
  | 'horde'
  | 'ascension'
  | 'bestiary'
  | 'bossRush'
  | 'stats'
  | 'lair'
  | 'trials'
  | 'board'
  | 'settings'
  | 'back'
  | 'reset'
  | 'pact'
  | 'challenge'
  | 'seed';

/** Title screen and soul shop. */
export function drawMainMenu(
  ui: Ui,
  meta: MetaProgress,
  time: number,
  touchActive: boolean,
  resumable: { biome: 1 | 2 | 3; room: number } | null = null,
  /** The Dark Pact offer (a rewarded ad for a head start): hidden, on offer, or playing. */
  pact: 'hidden' | 'offer' | 'watching' = 'hidden',
  /** A friend's seed that arrived by link, waiting to be taken up. */
  challenge: { seed: string; kills: number | null } | null = null,
): MenuAction {
  const ctx = ui.ctx;

  // Background: slow drifting embers over a dark field. Filled edge to edge of the
  // glass, notch strips included — a title screen that stopped at the safe area
  // would frame itself in two black bars.
  ctx.fillStyle = '#07070a';
  ctx.fillRect(ui.bleed.x, ui.bleed.y, ui.bleed.w, ui.bleed.h);
  // The ash map behind the title — the name of the game written over the city at its
  // heart — once there is anything burned to show on it. Up here, not behind the
  // buttons, where a phone would hide all of it.
  if (meta.lifetime.runs > 0) {
    const mapR = Math.min(ui.width * 0.46, ui.height * 0.17);
    drawAshMap(ui, meta.ashes, meta.lifetime.victories, meta.deepestBiomeReached, time, ui.width / 2, ui.height * 0.2, mapR);
  }
  drawMenuAtmosphere(ui, time);

  ui.fittedText('SAMARKAND', ui.width / 2, ui.height * 0.2, {
    size: 56,
    color: PALETTE.blood,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 18,
    maxWidth: ui.width - 48,
  });
  ui.fittedText(t('menu.tagline'), ui.width / 2, ui.height * 0.2 + 44, {
    size: 15,
    color: PALETTE.muted,
    align: 'center',
    baseline: 'middle',
    italic: true,
    letterSpacing: 1,
    maxWidth: ui.width - 48,
  });
  // Nights in a row, and what tonight's first hunt pays for keeping it.
  const nights = meta.streakToday();
  if (meta.lifetime.runs > 0) {
    const huntedToday = meta.streak.day === dailyKey();
    const line = huntedToday
      ? t('streak.menuDone', { n: nights })
      : t('streak.menuOpen', { n: nights + 1, souls: streakReward(nights + 1) });
    ui.fittedText(line, ui.width / 2, ui.height * 0.2 + 72, {
      size: 13,
      color: huntedToday ? PALETTE.dim : PALETTE.gold,
      align: 'center',
      baseline: 'middle',
      maxWidth: ui.width - 48,
    });
    // What the map behind the title says, in words.
    ui.fittedText(
      t('ashes.line', { n: totalBurned(meta.ashes), towers: towersFallen(meta.lifetime.victories), total: ASHES.towers }),
      ui.width / 2,
      ui.height * 0.2 + 92,
      { size: 11, color: '#c98a5a', align: 'center', baseline: 'middle', italic: true, maxWidth: ui.width - 48 },
    );
  }

  let action: MenuAction = 'none';

  const buttonW = 260;
  const bx = ui.width / 2 - buttonW / 2;
  let by = ui.height * 0.36;

  // The body is named on the hunt button itself, so the choice is visible from the
  // title screen even though it is made in the lair. A pending checkpoint takes
  // over that same line — it's the more useful thing to tell the player about
  // right before they commit to the next hunt — but only one this hunt would
  // actually resume: a checkpoint from another rung is dropped, not continued.
  const huntSub = meta.canResumeCheckpoint
    ? t('menu.huntResume', {
        name: meta.species.name,
        biome: t(`menu.biome.${meta.checkpointBiome}`),
        room: meta.checkpointDepth + 1,
      })
    : t('menu.huntAs', { name: meta.species.name });
  // A run the app was taken away from mid-climb owns the hunt button until it is
  // finished: starting over from here would silently throw away its souls. To end it
  // on purpose, continue and leave from the pause screen — that scores it.
  if (resumable) {
    if (
      ui.button(rect(bx, by, buttonW, 52), t('menu.continue'), {
        accent: PALETTE.blood,
        size: 18,
        sub: t('menu.continueSub', { biome: t(`menu.biome.${resumable.biome}`), room: resumable.room }),
      })
    ) {
      action = 'resume';
    }
  } else if (
    ui.button(rect(bx, by, buttonW, 52), t('menu.hunt'), {
      accent: PALETTE.blood,
      size: 18,
      sub: huntSub,
    })
  ) {
    action = 'start';
  }
  by += 60;

  // A friend's run, come by link: right under the hunt, since it is why this player
  // opened the game at all.
  // One offer under the hunt at a time — a phone has room for exactly one — and the
  // friend's challenge, when there is one, is the more important.
  if (!resumable && challenge) {
    const label =
      challenge.kills !== null
        ? t('challenge.acceptKills', { seed: challenge.seed, n: challenge.kills })
        : t('challenge.accept', { seed: challenge.seed });
    if (ui.button(rect(bx + 10, by - 4, buttonW - 20, 32), label, { accent: PALETTE.gold, size: 12 })) {
      action = 'challenge';
    }
    by += 36;
  } else if (!resumable && pact !== 'hidden') {
    // The Dark Pact: the same hunt, begun with gifts, for one rewarded ad. Under the
    // hunt button and smaller than it — an offer, never the way in.
    if (
      ui.button(rect(bx + 20, by - 4, buttonW - 40, 32), pact === 'watching' ? t('pact.watching') : t('pact.offer'), {
        accent: '#b78cff',
        size: 12,
        disabled: pact === 'watching',
      })
    ) {
      action = 'pact';
    }
    by += 36;
  }

  // A first-timer gets one door. Ten buttons of near-equal weight make the hunt one
  // choice among many for someone who has not yet seen a single fight, and the lair
  // (a shop) means nothing with no souls in the purse. The rest arrive as the player
  // earns a use for them: the lair after the first run, everything after the second.
  // A profile that already has runs on it never sees this — only a fresh install does.
  const runs = meta.lifetime.runs;
  const showLair = runs >= 1;
  const showAll = runs >= 2;

  by = drawAscensionRow(ui, meta, bx, by, buttonW, () => (action = 'ascension'));
  // A rung above zero is always the whole climb from the first biome (see
  // `Game.beginRun`), so the start-biome choice only matters on rung 0.
  if (meta.selectedAscension === 0) by = drawBiomeSelect(ui, meta, bx, by, buttonW);

  if (showAll) {
    // The board sits beside the daily it ranks, as a narrow button of its own —
    // where a board can be reached at all.
    const boardW = leaderboardAvailable() ? 58 : 0;
    const dailyW = buttonW - (boardW > 0 ? boardW + 6 : 0);
    if (ui.button(rect(bx, by, dailyW, 42), t('menu.daily'), { accent: '#8fd6a8', size: 15, sub: dailySubtitle(meta) })) {
      action = 'daily';
    }
    if (boardW > 0 && ui.button(rect(bx + dailyW + 6, by, boardW, 42), t('menu.board'), { accent: '#8fd6a8', size: 11 })) {
      action = 'board';
    }
    by += 54;
    // The week's rule on the daily, in a line of its own under the button.
    const week = weeklyModifier();
    ui.fittedText(
      t('weekly.line', { name: t(`weekly.${week.id}.name`), rule: t(`weekly.${week.id}.desc`) }),
      ui.width / 2,
      by - 1,
      { size: 11, color: '#8fd6a8', align: 'center', baseline: 'middle', italic: true, maxWidth: Math.min(ui.width - 24, 420), minScale: 0.7 },
    );
    by += 18;

    // The two arena modes share a row: both are one fight against escalating odds,
    // not a hunt across a map.
    const arenaW = (buttonW - 6) / 2;
    if (
      ui.button(rect(bx, by, arenaW, 42), t('menu.horde'), {
        accent: PALETTE.bloodBright,
        size: 15,
        sub: t('horde.progress', { level: Math.min(meta.hordeLevelUnlocked, HORDE_LEVELS.length), total: HORDE_LEVELS.length }),
      })
    ) {
      action = 'horde';
    }
    if (
      ui.button(rect(bx + arenaW + 6, by, arenaW, 42), t('menu.bossRush'), {
        accent: PALETTE.gold,
        size: 15,
        sub: t('bossRush.menuSub', { n: meta.bossRush.bestDefeated, total: BOSS_RUSH_STAGES.length }),
      })
    ) {
      action = 'bossRush';
    }
    by += 54;
  }

  if (showLair) {
    if (
      ui.button(rect(bx, by, buttonW, 42), t('menu.lair'), {
        accent: PALETTE.gold,
        size: 15,
        // The purse sits on the shop's own button: a separate line under the menu ran
        // into the volume control on a phone once the menu grew an offer row.
        sub: `${t('unit.souls', { n: Math.floor(meta.souls) })} · ${t('lair.progress', { owned: meta.unlockedCount, total: meta.unlockableCount })}`,
      })
    ) {
      action = 'lair';
    }
    by += 52;
  }

  if (showAll) {
    // The last three share a row: they are places to look at what you have done,
    // not things to do, and giving each a full-width slot would bury the hunt button.
    const thirdW = (buttonW - 12) / 3;
    if (ui.button(rect(bx, by, thirdW, 40), t('menu.chronicle'), { accent: '#9fd7ff', size: 12 })) {
      action = 'stats';
    }
    if (
      ui.button(rect(bx + thirdW + 6, by, thirdW, 40), t('menu.trials'), {
        accent: PALETTE.gold,
        size: 12,
        sub: questsSub(meta),
      })
    ) {
      action = 'trials';
    }
    if (
      ui.button(rect(bx + (thirdW + 6) * 2, by, thirdW, 40), t('menu.bestiary'), {
        accent: PALETTE.bloodBright,
        size: 12,
        sub: `${BESTIARY_IDS.filter((id) => isEnemyKnown(meta.lifetime, id)).length} / ${BESTIARY_IDS.length}`,
      })
    ) {
      action = 'bestiary';
    }
    by += 48;
  }

  // A friend's seed shares the settings row: a thing to do now and then, not a mode.
  const seedW = showAll ? 110 : 0;
  const settingsW = buttonW - (seedW > 0 ? seedW + 6 : 0);
  if (ui.button(rect(bx, by, settingsW, 34), t('menu.settings'), { accent: PALETTE.muted, size: 13 })) {
    action = 'settings';
  }
  if (seedW > 0 && ui.button(rect(bx + settingsW + 6, by, seedW, 34), t('challenge.menu'), { accent: '#9fd7ff', size: 12 })) {
    action = 'seed';
  }

  // Banked souls, shown where the shop panel used to be — the shop is its own
  // screen now, since content unlocks need far more room than stat rows did.
  // Not before the first run: "0 souls" is a number with nothing to say yet.
  if (showLair && by + 56 < ui.height - 96) {
    ui.text(t('unit.souls', { n: Math.floor(meta.souls) }), ui.width / 2, by + 56, {
      size: 16,
      color: '#cfeaff',
      align: 'center',
      baseline: 'middle',
      bold: true,
    });
  }

  drawAudioControl(ui, meta);

  // Touch gets its own line rather than none at all — the keyboard one names keys
  // that aren't there, but leaving the footer blank told a phone player nothing
  // before they even reached the arena's own hint.
  ui.text(touchActive ? t('menu.controlsFooterTouch') : t('menu.controlsFooter'), ui.width / 2, ui.height - 22, {
    size: 12,
    color: PALETTE.dim,
    align: 'center',
    baseline: 'middle',
  });

  return action;
}

/**
 * One line under the daily button.
 *
 * Before you have played it, the seed and the time left — the two things that make
 * it a shared event. Afterwards, the score to beat, since the run can be replayed.
 */
/** The Trials button's line: today's quests while any are open, the trial count after. */
function questsSub(meta: MetaProgress): string {
  const q = meta.todaysQuests();
  const done = q.claimed.filter(Boolean).length;
  if (done < q.ids.length) return t('menu.questsSub', { done, total: q.ids.length });
  return `${meta.achievementCount} / ${meta.achievementTotal}`;
}

function dailySubtitle(meta: MetaProgress): string {
  const today = meta.todaysDaily();
  if (today.runs === 0) {
    return t('daily.subFresh', {
      seed: seedLabel(dailySeed()),
      time: formatCountdown(secondsUntilNextDaily()),
    });
  }
  if (today.victory) return t('daily.subVictory', { kills: today.bestKills });
  return t('daily.subPlayed', { rooms: today.bestRooms, kills: today.bestKills });
}

/**
 * The ascension ladder's entry: one row naming the chosen rung, opening the
 * ladder screen. Hidden until the first victory opens the ladder — before that
 * it would be a door with nothing behind it.
 */
function drawAscensionRow(
  ui: Ui,
  meta: MetaProgress,
  x: number,
  y: number,
  w: number,
  onOpen: () => void,
): number {
  if (!meta.ascensionOpen) return y;
  const level = meta.selectedAscension;
  const label =
    level === 0
      ? t('ascension.menuRowNone', { available: meta.ascensionAvailable })
      : t('ascension.menuRow', { level, name: ascensionRungName(level) });
  if (ui.button(rect(x, y, w, 30), label, { accent: PALETTE.gold, size: 13 })) onOpen();
  return y + 30 + 10;
}

/**
 * Which biome the next hunt starts in.
 *
 * Hidden entirely on a profile that has never reached a second biome — there is
 * nothing to page through yet, and showing an arrow pair with nowhere to go would
 * just be a question with one answer. Once it appears, flipping past the first
 * biome starts a standalone run there instead of the usual one that grows into it:
 * see `Game.beginRun`.
 *
 * Returns the y position just past the row, so the caller can place what comes
 * next without duplicating this layout's numbers — same convention as the results
 * columns.
 */
function drawBiomeSelect(ui: Ui, meta: MetaProgress, x: number, y: number, w: number): number {
  if (meta.deepestBiomeReached < 2) return y;

  const arrowW = 28;
  const rowH = 28;
  const gap = 6;
  const labelW = w - arrowW * 2 - gap * 2;

  if (
    ui.button(rect(x, y, arrowW, rowH), '‹', {
      size: 14,
      accent: PALETTE.muted,
      disabled: meta.selectedStartBiome <= 1,
    })
  ) {
    meta.chooseStartBiome(meta.selectedStartBiome - 1);
  }

  const labelRect = rect(x + arrowW + gap, y, labelW, rowH);
  ui.panel(labelRect, {
    fill: 'rgba(20,19,23,0.75)',
    border: 'rgba(148,138,118,0.3)',
    radius: 5,
    shadow: false,
  });
  ui.text(
    t(`menu.biome.${meta.selectedStartBiome}`),
    labelRect.x + labelRect.w / 2,
    labelRect.y + labelRect.h / 2,
    { size: 13, color: PALETTE.ink, align: 'center', baseline: 'middle' },
  );

  if (
    ui.button(rect(x + arrowW + gap + labelW + gap, y, arrowW, rowH), '›', {
      size: 14,
      accent: PALETTE.muted,
      disabled: meta.selectedStartBiome >= meta.deepestBiomeReached,
    })
  ) {
    meta.chooseStartBiome(meta.selectedStartBiome + 1);
  }

  return y + rowH + 12;
}

/**
 * Volume control.
 *
 * Mutates `meta` in place and lets the game push the value into the audio engine
 * each frame — that keeps the widget stateless and means the setting is already
 * saved by the time the player starts a run.
 */
function drawAudioControl(ui: Ui, meta: MetaProgress): void {
  const x = 40;
  const y = ui.height - 62;
  const barW = 150;

  const muteRect = rect(x, y - 11, 60, 24);
  if (ui.button(muteRect, meta.muted ? t('audio.unmute') : t('audio.mute'), { size: 11, accent: '#9fd7ff' })) {
    meta.muted = !meta.muted;
    meta.save();
  }

  const barRect = rect(x + 74, y - 5, barW, 10);
  const zone = ui.hitZone(barRect);
  ui.bar(barRect, meta.muted ? 0 : meta.volume, {
    color: zone.hovered ? '#cfeaff' : '#7fb2ff',
    background: 'rgba(0,0,0,0.55)',
    radius: 3,
  });

  // Click anywhere on the bar to jump to that level, drag to scrub.
  if (zone.hovered && (zone.clicked || ui.isMouseDown)) {
    meta.volume = clamp((ui.mouseX - barRect.x) / barRect.w, 0, 1);
    meta.muted = false;
    if (zone.clicked) meta.save();
  }

  ui.text(`${Math.round(meta.volume * 100)}%`, x + 74 + barW + 10, y, {
    size: 11,
    color: PALETTE.dim,
    baseline: 'middle',
  });
}

/**
 * Language switch.
 *
 * Each label is always shown in its own language (never translated), so a player
 * who can't read the current locale can still find their way to one they can.
 */
/**
 * Drifting embers behind the title and the overlay screens.
 *
 * Exported so screens like the lair can reuse the backdrop without drawing the menu
 * itself — a menu drawn underneath keeps registering click zones that steal clicks
 * aimed at the screen on top.
 */
export function drawMenuBackdrop(ui: Ui, time: number): void {
  ui.ctx.fillStyle = '#07070a';
  ui.ctx.fillRect(ui.bleed.x, ui.bleed.y, ui.bleed.w, ui.bleed.h);
  drawMenuAtmosphere(ui, time);
}

function drawMenuAtmosphere(ui: Ui, time: number): void {
  const ctx = ui.ctx;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // A deterministic ember field — no allocation, no particle system needed.
  for (let i = 0; i < 60; i++) {
    const seed = i * 12.9898;
    const speed = 8 + (i % 7) * 3;
    const x = ((Math.sin(seed) * 0.5 + 0.5) * ui.width + Math.sin(time * 0.2 + i) * 30) % ui.width;
    const y = (ui.height - ((time * speed + i * 137) % (ui.height + 200))) + 100;
    const alpha = 0.12 + (Math.sin(time * 2 + i) * 0.5 + 0.5) * 0.2;
    const r = 1 + (i % 3);

    ctx.globalAlpha = alpha;
    ctx.fillStyle = i % 5 === 0 ? '#d8a13a' : '#a8232a';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }

  ctx.globalAlpha = 1;
  ctx.restore();
}

// ---------------------------------------------------------------------------

/** Below this the chronicle's three columns stack into one scrollable column. */
const CHRONICLE_COLUMNS_WIDTH = 960;
/** ...and below this height a column can't hold its longest section. */
const CHRONICLE_COLUMNS_HEIGHT = 600;

/**
 * Lifetime record screen.
 *
 * Three sections — the campaign's totals and records, the Horde's, and the
 * player's habits — side by side when there is room, else one scrollable column,
 * the same trade the results screen makes.
 */
export function drawLifetime(ui: Ui, input: Input, meta: MetaProgress, view: { scroll: number }): MenuAction {
  ui.scrim(0.94);

  ui.fittedText(t('menu.chronicle').toUpperCase(), ui.width / 2, 56, {
    size: 30,
    color: PALETTE.gold,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 10,
    maxWidth: ui.width - 48,
  });

  const sections = [drawChronicleTotals, drawChronicleHorde, drawChronicleHabits];
  const top = 108;
  const bottom = ui.height - 96;

  if (ui.width >= CHRONICLE_COLUMNS_WIDTH && ui.height >= CHRONICLE_COLUMNS_HEIGHT) {
    const margin = 40;
    const gap = 24;
    const columnW = (ui.width - margin * 2 - gap * 2) / 3;
    sections.forEach((draw, i) => {
      const bounds = rect(margin + i * (columnW + gap), top, columnW, bottom - top);
      ui.panel(bounds, { fill: 'rgba(12,11,15,0.85)' });
      ui.ctx.save();
      ui.ctx.beginPath();
      ui.ctx.rect(bounds.x, bounds.y, bounds.w, bounds.h);
      ui.ctx.clip();
      draw(ui, meta, bounds.x + 24, bounds.y + 30, bounds.w - 48);
      ui.ctx.restore();
    });
  } else {
    drawChronicleStacked(ui, input, meta, view, sections, top, bottom);
  }

  // Sized to the screen rather than fixed at 180: on a phone two fixed buttons
  // either side of centre ran off both edges.
  const buttonW = Math.min(180, (ui.width - 48 - 20) / 2);
  let action: MenuAction = 'none';
  if (ui.button(rect(ui.width / 2 - 10 - buttonW, ui.height - 74, buttonW, 44), t('lifetime.back'), { accent: '#9fd7ff' })) {
    action = 'back';
  }
  if (
    ui.button(rect(ui.width / 2 + 10, ui.height - 74, buttonW, 44), t('lifetime.resetAll'), {
      accent: PALETTE.blood,
    })
  ) {
    action = 'reset';
  }
  if (input.consumePress('pause')) action = 'back';

  return action;
}

type ChronicleSection = (ui: Ui, meta: MetaProgress, x: number, y: number, w: number) => number;

/** The narrow layout: every section in one clipped, scrollable column. */
function drawChronicleStacked(
  ui: Ui,
  input: Input,
  meta: MetaProgress,
  view: { scroll: number },
  sections: readonly ChronicleSection[],
  viewTop: number,
  viewBottom: number,
): void {
  const ctx = ui.ctx;
  const viewH = Math.max(60, viewBottom - viewTop);
  const gap = 22;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, viewTop, ui.width, viewH);
  ctx.clip();
  let cursorY = viewTop + 14 - view.scroll;
  let totalHeight = 14;
  for (const draw of sections) {
    const h = draw(ui, meta, 20, cursorY, ui.width - 40) + gap;
    cursorY += h;
    totalHeight += h;
  }
  ctx.restore();

  const maxScroll = Math.max(0, totalHeight - viewH);
  // Sign only, as on the results screen: wheel and touch-drag magnitudes disagree.
  if (input.wheel !== 0) view.scroll += (input.wheel > 0 ? 1 : -1) * 72;
  view.scroll = clamp(view.scroll, 0, maxScroll);

  if (maxScroll > 0) {
    const thumbH = Math.max(24, (viewH * viewH) / totalHeight);
    const thumbY = viewTop + (viewH - thumbH) * (view.scroll / maxScroll);
    ctx.fillStyle = 'rgba(148,138,118,0.18)';
    ctx.fillRect(ui.width - 9, viewTop, 4, viewH);
    ctx.fillStyle = 'rgba(216,161,58,0.6)';
    ctx.fillRect(ui.width - 9, thumbY, 4, thumbH);
  }
}

/** Every chronicle section draws from (x, y) down and returns the height it used. */
function drawChronicleTotals(ui: Ui, meta: MetaProgress, x: number, top: number, w: number): number {
  const l = meta.lifetime;
  let y = top;

  ui.heading(t('heading.total'), x, y, w);
  y += 26;

  const totals: Array<[string, string]> = [
    [t('lifetime.runs'), `${l.runs}`],
    [t('lifetime.victories'), `${l.victories}`],
    [t('lifetime.deaths'), `${l.deaths}`],
    [t('resultStat.killedHumans'), `${l.totalKills}`],
    [t('lifetime.buildingsDestroyed'), `${l.totalBuildings}`],
    [t('lifetime.soulsCollected'), formatNumber(l.totalSouls)],
    [t('lifetime.damageDealt'), formatNumber(l.totalDamageDealt)],
    [t('resultStat.damageTaken'), formatNumber(l.totalDamageTaken)],
    [t('lifetime.playtime'), formatTime(l.totalPlaytime)],
  ];
  for (const [label, value] of totals) {
    ui.statRow(label, value, x, y, w, {});
    y += 23;
  }

  y += 16;
  ui.heading(t('heading.records'), x, y, w);
  y += 26;

  const records: Array<[string, string]> = [
    [t('lifetime.deepestRoom'), t('unit.rooms', { n: l.deepestRoom })],
    [t('lifetime.mostKills'), `${l.bestKills}`],
    [t('lifetime.bestDps'), formatNumber(l.bestDps)],
    [t('resultStat.biggestHit'), formatNumber(l.largestHit)],
    [t('lifetime.mostSouls'), formatNumber(l.bestSoulsInRun)],
    [t('lifetime.highestRung'), meta.ascensionCleared > 0 ? `${meta.ascensionCleared}` : '—'],
    [t('lifetime.soulsInvested'), formatNumber(meta.soulsInvested())],
  ];
  for (const [label, value] of records) {
    ui.statRow(label, value, x, y, w, { color: PALETTE.gold });
    y += 23;
  }

  return y - top;
}

/** The Horde's own ledger: attempts, the ladder, and a best per arena. */
function drawChronicleHorde(ui: Ui, meta: MetaProgress, x: number, top: number, w: number): number {
  const l = meta.lifetime;
  const best = meta.hordeBest();
  let y = top;

  ui.heading(t('horde.title'), x, y, w, PALETTE.blood);
  y += 26;

  const rows: Array<[string, string, string]> = [
    [t('lifetime.runs'), `${l.hordeRuns}`, PALETTE.ink],
    [t('lifetime.victories'), `${l.hordeVictories}`, PALETTE.ink],
    [t('lifetime.hordeLadder'), `${meta.hordeLevelsBeaten} / ${HORDE_LEVELS.length}`, PALETTE.ink],
    [t('lifetime.hordeLongest'), formatTime(best.seconds), PALETTE.gold],
    [t('lifetime.hordeBestWave'), `${best.wave}`, PALETTE.gold],
    [t('lifetime.mostKills'), `${best.kills}`, PALETTE.gold],
  ];
  for (const [label, value, color] of rows) {
    ui.statRow(label, value, x, y, w, { color });
    y += 23;
  }

  y += 16;
  ui.heading(t('heading.arenas'), x, y, w);
  y += 26;

  for (const entry of HORDE_LEVELS) {
    const record = meta.hordeRecords[entry.level];
    const locked = entry.level > meta.hordeLevelUnlocked;
    const value = record
      ? t('lifetime.arenaBest', { time: formatTime(record.bestSeconds), wave: record.bestWave })
      : '—';
    const color = record && record.bestSeconds >= entry.targetSeconds ? PALETTE.good : PALETTE.ink;
    ui.statRow(t('lifetime.arena', { n: entry.level }), value, x, y, w, { size: 13, color, muted: locked });
    y += 21;
  }

  return y - top;
}

/** How the player likes to hunt: elements, victims, favourite cards, nemesis. */
function drawChronicleHabits(ui: Ui, meta: MetaProgress, x: number, top: number, w: number): number {
  const l = meta.lifetime;
  let y = top;

  ui.heading(t('heading.elements'), x, y, w);
  y += 24;

  const totalElemental = DAMAGE_TYPES.reduce((sum, t) => sum + l.damageByType[t], 0);
  const segments = DAMAGE_TYPES.filter((t) => l.damageByType[t] > 0).map((t) => ({
    value: l.damageByType[t],
    color: DAMAGE_INFO[t].color,
    type: t,
  }));
  ui.stackedBar(rect(x, y, w, 12), segments);
  y += 24;

  for (const segment of segments.sort((a, b) => b.value - a.value).slice(0, 6)) {
    const share = totalElemental > 0 ? segment.value / totalElemental : 0;
    ui.swatch(x + 5, y, segment.color, 4);
    ui.text(DAMAGE_INFO[segment.type].name, x + 16, y, {
      size: 13,
      color: PALETTE.muted,
      baseline: 'middle',
    });
    ui.text(`${(share * 100).toFixed(0)}%`, x + w, y, {
      size: 13,
      color: segment.color,
      align: 'right',
      baseline: 'middle',
      bold: true,
    });
    y += 20;
  }

  y += 14;
  ui.heading(t('heading.victims'), x, y, w);
  y += 24;

  // Six, not eight: with the Horde column beside it this one has to fit a 720-high
  // screen with every list full.
  const kills = Object.entries(l.killsByEnemy).sort((a, b) => b[1] - a[1]).slice(0, 6);
  for (const [id, count] of kills) {
    ui.statRow(enemyName(id), `${count}`, x, y, w, { size: 13 });
    y += 20;
  }

  y += 14;
  ui.heading(t('heading.favoriteSkills'), x, y, w);
  y += 24;

  const skills = Object.entries(l.skillPicks).sort((a, b) => b[1] - a[1]).slice(0, 5);
  for (const [id, count] of skills) {
    ui.statRow(getCard(id)?.name ?? id, `×${count}`, x, y, w, { size: 13, color: '#9fd7ff' });
    y += 20;
  }

  y += 6;
  const found = SYNERGIES.filter((def) => (l.synergiesFound[def.id] ?? 0) > 0).length;
  ui.statRow(t('lifetime.synergiesFound'), `${found} / ${SYNERGIES.length}`, x, y, w, { size: 13, color: PALETTE.gold });
  y += 20;

  const nemesis = meta.nemesis();
  if (nemesis) {
    y += 14;
    ui.text(t('lifetime.nemesis', { name: nemesis.name, count: nemesis.count }), x, y, {
      size: 13,
      color: PALETTE.bad,
      baseline: 'middle',
      italic: true,
      maxWidth: w,
    });
    y += 10;
  }

  return y - top;
}

function enemyName(id: string): string {
  return HUMAN_ARCHETYPES[id as keyof typeof HUMAN_ARCHETYPES]?.name ?? id;
}

// ---------------------------------------------------------------------------

/** Tab overlay: the live build sheet, shown mid-run without leaving the fight. */
export function drawBuildSheet(
  ui: Ui,
  monster: Monster,
  tracker: RunStats,
  skills: Array<{ card: SkillCard; stacks: number }>,
): void {
  ui.scrim(0.86);

  ui.fittedText(t('buildSheet.title'), ui.width / 2, 46, {
    size: 24,
    color: PALETTE.ink,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 8,
    maxWidth: ui.width - 48,
  });

  const margin = 60;
  const columnW = (ui.width - margin * 2 - 40) / 2;
  const top = 84;
  const height = ui.height - top - 70;

  drawBuildSheetStats(ui, monster, tracker, rect(margin, top, columnW, height));
  drawBuildSheetSkills(ui, monster, tracker, skills, rect(margin + columnW + 40, top, columnW, height));

  ui.text(t('buildSheet.close'), ui.width / 2, ui.height - 34, {
    size: 12,
    color: PALETTE.dim,
    align: 'center',
    baseline: 'middle',
  });
}

/** Left column: live stats, elemental conversions, form (mutations), curses, traits. */
function drawBuildSheetStats(ui: Ui, monster: Monster, tracker: RunStats, panel: Rect): void {
  ui.panel(panel, { fill: 'rgba(12,11,15,0.9)' });
  const x = panel.x + 24;
  const w = panel.w - 48;
  let y = panel.y + 30;

  ui.heading(t('heading.stats'), x, y, w);
  y += 26;

  const shown: StatKey[] = [
    'maxHp',
    'damage',
    'attackSpeed',
    'critChance',
    'critDamage',
    'moveSpeed',
    'armor',
    'dodge',
    'lifesteal',
    'projectiles',
    'pierce',
    'bounce',
    'range',
    'armorPen',
    'hpRegen',
    'thorns',
  ];

  const half = Math.ceil(shown.length / 2);
  shown.forEach((key, i) => {
    const col = i < half ? 0 : 1;
    const row = i % half;
    const colX = x + col * (w / 2 + 8);
    const colW = w / 2 - 12;
    const value = monster.stats.get(key);
    const base = monster.stats.getBase(key);
    const better = LOWER_IS_BETTER.has(key) ? value < base : value > base;

    ui.statRow(statLabel(key), formatStat(key, value), colX, y + row * 21, colW, {
      size: 12,
      color: value === base ? PALETTE.ink : better ? PALETTE.good : PALETTE.bad,
    });
  });
  y += half * 21 + 18;

  ui.heading(t('heading.elements'), x, y, w);
  y += 24;

  const conversions = monster.stats.conversions();
  if (conversions.length === 0) {
    ui.text(t('buildSheet.purePhysical'), x, y, { size: 13, color: PALETTE.dim, italic: true, baseline: 'middle' });
    y += 20;
  } else {
    for (const conversion of conversions) {
      const info = DAMAGE_INFO[conversion.type];
      ui.swatch(x + 5, y, info.color, 4);
      ui.text(info.name, x + 16, y, { size: 13, color: PALETTE.muted, baseline: 'middle' });
      ui.text(
        `+${(conversion.fraction * 100).toFixed(0)}% · ×${monster.stats.damageMultiplierFor(conversion.type).toFixed(2)}`,
        x + w,
        y,
        { size: 13, color: info.color, align: 'right', baseline: 'middle', bold: true },
      );
      y += 20;
    }
  }

  y += 12;
  ui.heading(t('heading.form'), x, y, w);
  y += 22;
  if (tracker.mutationsTaken.length === 0) {
    ui.text(t('buildSheet.baseForm'), x, y, {
      size: 13,
      color: PALETTE.dim,
      italic: true,
      baseline: 'middle',
    });
    y += 20;
  } else {
    for (const mutation of tracker.mutationsTaken) {
      ui.swatch(x + 5, y, '#b06cff', 4);
      ui.text(mutation.name, x + 16, y, { size: 13, color: '#e0ccff', baseline: 'middle' });
      ui.text(t('buildSheet.roomShort', { n: mutation.room + 1 }), x + w, y, {
        size: 12,
        color: PALETTE.dim,
        align: 'right',
        baseline: 'middle',
      });
      y += 20;
    }
  }

  // Curses sit right under the form: they are as permanent as a mutation and the
  // player needs to weigh them together when reading their build.
  y += 12;
  const carried = [...monster.curses].map(getCurse).filter((c): c is Curse => c !== undefined);
  y = drawCurseList(ui, carried, x, y, w);

  y += 12;
  ui.heading(t('heading.traits'), x, y, w);
  y += 22;
  // A synergy's granted behaviour is listed under its own name below, not as a trait.
  const behaviors = monster.stats.behaviorList().filter((flag) => !SYNERGIES.some((s) => s.grants === flag));
  if (behaviors.length === 0) {
    ui.text(t('buildSheet.noTraits'), x, y, { size: 13, color: PALETTE.dim, italic: true, baseline: 'middle' });
  } else {
    y += ui.paragraph(behaviors.map(behaviorLabel).join(' · '), x, y, w, {
      size: 12,
      color: '#c9a0ff',
      lineHeight: 18,
    });
  }

  const synergies = monster.synergies.list;
  if (synergies.length > 0) {
    y += 22;
    ui.heading(t('heading.synergies'), x, y, w);
    y += 22;
    for (const def of synergies) {
      ui.text(synergyName(def), x, y, { size: 13, color: def.color, baseline: 'middle', bold: true });
      y += 17;
      y += ui.paragraph(synergyDescription(def), x, y, w, {
        size: 11,
        color: PALETTE.muted,
        baseline: 'middle',
        lineHeight: 15,
      }) + 4;
    }
  }
}

/** Right column: taken skills, this-run live numbers, damage-by-type bar. */
function drawBuildSheetSkills(
  ui: Ui,
  monster: Monster,
  tracker: RunStats,
  skills: Array<{ card: SkillCard; stacks: number }>,
  panel: Rect,
): void {
  ui.panel(panel, { fill: 'rgba(12,11,15,0.9)' });
  const rxi = panel.x + 24;
  const rw = panel.w - 48;
  let ry = panel.y + 30;

  ui.heading(t('heading.skills'), rxi, ry, rw);
  ry += 26;

  if (skills.length === 0) {
    ui.text(t('buildSheet.noSkills'), rxi, ry, {
      size: 13,
      color: PALETTE.dim,
      italic: true,
      baseline: 'middle',
    });
    ry += 22;
  } else {
    for (const entry of skills) {
      const style = RARITY[entry.card.rarity];
      ui.swatch(rxi + 5, ry, style.color, 4);
      ui.text(entry.card.name, rxi + 16, ry, {
        size: 13,
        color: PALETTE.ink,
        baseline: 'middle',
      });
      if (entry.stacks > 1) {
        ui.text(`×${entry.stacks}`, rxi + rw, ry, {
          size: 12,
          color: style.color,
          align: 'right',
          baseline: 'middle',
          bold: true,
        });
      }
      ry += 19;
    }
  }

  ry += 16;
  ui.heading(t('heading.thisRun'), rxi, ry, rw);
  ry += 26;

  const live: Array<[string, string]> = [
    [t('resultStat.killedShort'), `${tracker.totalKills}`],
    [t('resultStat.damageShort'), formatNumber(tracker.totalDamageDealt)],
    ['DPS', formatNumber(tracker.averageDps)],
    [t('resultStat.crit'), `${(tracker.critRate * 100).toFixed(0)}%`],
    [t('resultStat.accuracy'), `${(tracker.accuracy * 100).toFixed(0)}%`],
    [t('resultStat.receivedShort'), formatNumber(tracker.totalDamageTaken)],
    [t('resultStat.soulsShort'), `${Math.floor(monster.souls)}`],
    [t('resultStat.buildingsShort'), `${tracker.buildingsDestroyed}`],
  ];
  for (const [label, value] of live) {
    ui.statRow(label, value, rxi, ry, rw, { size: 13 });
    ry += 21;
  }

  ry += 12;
  ui.heading(t('heading.damageByType'), rxi, ry, rw);
  ry += 20;
  const segments = DAMAGE_TYPES.filter((t) => tracker.damageDealtByType[t] > 0).map((t) => ({
    value: tracker.damageDealtByType[t],
    color: DAMAGE_INFO[t].color,
  }));
  ui.stackedBar(rect(rxi, ry, rw, 10), segments);
}

function behaviorLabel(flag: string): string {
  return t(`behavior.${flag}`);
}

// ---------------------------------------------------------------------------

export type PauseAction = 'none' | 'resume' | 'menu' | 'settings';

export function drawPause(ui: Ui, touchActive: boolean): PauseAction {
  ui.scrim(0.78);

  ui.fittedText(t('pause.title'), ui.width / 2, ui.height / 2 - 90, {
    size: 30,
    color: PALETTE.ink,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 10,
    maxWidth: ui.width - 48,
  });

  let action: PauseAction = 'none';
  if (ui.button(rect(ui.width / 2 - 120, ui.height / 2 - 30, 240, 48), t('pause.resume'))) {
    action = 'resume';
  }
  // Settings sit above 'abandon' on purpose. The reason to open this menu mid-run is
  // usually to turn the camera shake down, and that button must not be next to the
  // one that throws the run away.
  if (
    ui.button(rect(ui.width / 2 - 120, ui.height / 2 + 26, 240, 34), t('menu.settings'), {
      accent: PALETTE.gold,
      size: 14,
    })
  ) {
    action = 'settings';
  }
  if (
    ui.button(rect(ui.width / 2 - 120, ui.height / 2 + 68, 240, 40), t('pause.abandon'), {
      accent: PALETTE.blood,
      size: 14,
    })
  ) {
    action = 'menu';
  }

  // The Resume button above is already the tap target; ESC doesn't exist to hint at.
  if (!touchActive) {
    ui.text(t('pause.hint'), ui.width / 2, ui.height / 2 + 126, {
      size: 12,
      color: PALETTE.dim,
      align: 'center',
      baseline: 'middle',
    });
  }

  return action;
}

/** Between-room banner announcing the next settlement. */
export function drawRoomIntro(ui: Ui, name: string, index: number, progress: number): void {
  // Fade in over the first third, hold, fade out over the last third.
  const alpha = progress < 0.3 ? progress / 0.3 : progress > 0.7 ? (1 - progress) / 0.3 : 1;

  ui.text(t('roomIntro.label', { n: index + 1 }), ui.width / 2, ui.height / 2 - 26, {
    size: 13,
    color: PALETTE.muted,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 6,
    alpha: clamp(alpha, 0, 1),
    outline: true,
  });
  ui.fittedText(name.toUpperCase(), ui.width / 2, ui.height / 2 + 6, {
    size: 34,
    color: PALETTE.ink,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 8,
    alpha: clamp(alpha, 0, 1),
    outline: true,
    maxWidth: ui.width - 48,
  });
}

/**
 * Carnage's big moments — a settlement breaking, a hunter arriving or falling. Same
 * place and fade as the room intro, so the beats of a room read as one family.
 */
export function drawCenterBanner(ui: Ui, title: string, sub: string, color: string, progress: number): void {
  const alpha = clamp(progress < 0.15 ? progress / 0.15 : progress > 0.7 ? (1 - progress) / 0.3 : 1, 0, 1);
  // A slight punch in: starts large, settles.
  const punch = 1 + Math.max(0, 0.15 - progress) * 2;
  ui.fittedText(title, ui.width / 2, ui.height / 2 - 40, {
    size: 34 * punch,
    color,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 6,
    alpha,
    outline: true,
    bold: true,
    maxWidth: ui.width - 32,
  });
  ui.fittedText(sub, ui.width / 2, ui.height / 2 - 6, {
    size: 14,
    color: PALETTE.ink,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 2,
    alpha,
    outline: true,
    maxWidth: ui.width - 40,
  });
}

/**
 * The boss-kill beat drawn over the arena: a flash that bleaches the frame for
 * an instant, a vignette that closes in while time is slowed, and the boss's
 * name with its verdict underneath. `progress` runs 0 → 1 over the whole beat.
 */
export function drawBossSlain(ui: Ui, name: string, progress: number, color: string): void {
  const ctx = ui.ctx;
  const p = clamp(progress, 0, 1);

  // Flash: sharp in the first instant, gone well before the text settles.
  const flash = Math.max(0, 1 - p / 0.12) * 0.45;
  if (flash > 0) {
    ctx.fillStyle = `rgba(255,244,220,${flash})`;
    ctx.fillRect(-ui.width, -ui.height, ui.width * 3, ui.height * 3);
  }

  // Vignette closes while the world is slowed, then lets go.
  const hold = p < 0.15 ? p / 0.15 : p > 0.75 ? (1 - p) / 0.25 : 1;
  const vignette = clamp(hold, 0, 1) * 0.55;
  if (vignette > 0) {
    const r = Math.hypot(ui.width, ui.height) / 2;
    const grad = ctx.createRadialGradient(ui.width / 2, ui.height / 2, r * 0.35, ui.width / 2, ui.height / 2, r);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(8,4,4,${vignette})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, ui.width, ui.height);
  }

  // Text arrives just after the flash, holds, and fades with the vignette.
  const textAlpha = clamp(p < 0.1 ? 0 : p < 0.22 ? (p - 0.1) / 0.12 : p > 0.8 ? (1 - p) / 0.2 : 1, 0, 1);
  if (textAlpha <= 0) return;
  // A slight settle: the title lands a little large and eases to its size.
  const settle = 1 + Math.max(0, 0.22 - p) * 0.6;
  const y = ui.height * 0.3;

  ui.fittedText(name.toUpperCase(), ui.width / 2, y, {
    size: Math.round(40 * settle),
    color: color,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 10,
    alpha: textAlpha,
    outline: true,
    bold: true,
    maxWidth: ui.width - 48,
  });
  ui.text(t('bossSlain.verdict'), ui.width / 2, y + 40, {
    size: 15,
    color: PALETTE.ink,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 8,
    alpha: textAlpha,
    outline: true,
  });
}

function hexToRgba(hex: string, alpha: number): string {
  if (!hex.startsWith('#') || hex.length !== 7) return hex;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
