import { BOSS_RUSH_STAGES } from '../balance';
import { leaderboardAvailable } from '../core/leaderboard';
import { t } from '../i18n';
import { ASHES, totalBurned, towersFallen } from '../progression/ashes';
import { ascensionRungName } from '../progression/ascension';
import { BESTIARY_IDS, isEnemyKnown } from '../progression/bestiary';
import { dailyKey, formatCountdown, secondsUntilNextDaily } from '../progression/daily';
import type { MetaProgress } from '../progression/meta';
import { streakReward } from '../progression/streak';
import { weeklyModifier } from '../progression/weekly';
import { drawAshMap } from './ashmap';
import { drawMenuBackdrop } from './screens';
import { PALETTE, rect, type Ui } from './widgets';

/**
 * The title screen, and the two lists behind it.
 *
 * The title screen answers one question — play on, or start over? — and everything
 * else is one tap away: other ways to play under Modes, what has been done so far
 * under Records. It used to carry all of it at once, a dozen buttons of equal weight.
 */

export type MenuAction =
  | { kind: 'none' }
  | { kind: 'continue' }
  | { kind: 'new' }
  | { kind: 'biome'; biome: 2 | 3 }
  | { kind: 'daily' }
  | { kind: 'challenge' }
  | { kind: 'pact' }
  | { kind: 'confirmed' }
  | { kind: 'horde' | 'bossRush' | 'ascension' | 'seed' }
  | { kind: 'lair' | 'settings' | 'stats' | 'trials' | 'bestiary' | 'board' };

export interface MenuView {
  page: 'main' | 'modes' | 'records';
  /** "Start over?" is up. `souls`: an unfinished run is waiting, and will be paid out. */
  confirm: { souls: boolean } | null;
}

export function newMenuView(): MenuView {
  return { page: 'main', confirm: null };
}

export interface MenuContext {
  /** A run the app was taken away from, or the checkpoint of the last one. */
  resume: { biome: 1 | 2 | 3; room: number } | null;
  /** The Dark Pact offer (a rewarded ad for a head start): hidden, on offer, or playing. */
  pact: 'hidden' | 'offer' | 'watching';
  /** A friend's seed that arrived by link, waiting to be taken up. */
  challenge: { seed: string; kills: number | null } | null;
}

const NONE: MenuAction = { kind: 'none' };
const GAP = 8;
/** Below this the title gives up its tagline: a phone held sideways. */
const SHORT_HEIGHT = 440;

export function drawMenu(ui: Ui, meta: MetaProgress, view: MenuView, time: number, context: MenuContext): MenuAction {
  drawMenuBackdrop(ui, time);
  if (view.confirm) return drawConfirm(ui, view, view.confirm.souls);
  if (view.page === 'modes') return drawModes(ui, meta, view, context);
  if (view.page === 'records') return drawRecords(ui, meta, view);
  return drawMain(ui, meta, view, time, context);
}

function drawMain(ui: Ui, meta: MetaProgress, view: MenuView, time: number, context: MenuContext): MenuAction {
  const { resume, challenge } = context;
  const runs = meta.lifetime.runs;
  const short = ui.height < SHORT_HEIGHT;
  const titleY = ui.height * (short ? 0.13 : 0.2);

  // The ash map behind the title — the name of the game written over the city at its
  // heart — once there is anything burned to show on it.
  if (runs > 0) {
    const mapR = Math.min(ui.width * 0.46, ui.height * 0.17);
    drawAshMap(ui, meta.ashes, meta.lifetime.victories, meta.deepestBiomeReached, time, ui.width / 2, titleY, mapR);
  }
  ui.fittedText('SAMARKAND', ui.width / 2, titleY, {
    size: 56,
    color: PALETTE.blood,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 18,
    maxWidth: ui.width - 48,
  });
  if (!short) {
    ui.fittedText(t('menu.tagline'), ui.width / 2, titleY + 44, {
      size: 15,
      color: PALETTE.muted,
      align: 'center',
      baseline: 'middle',
      italic: true,
      letterSpacing: 1,
      maxWidth: ui.width - 48,
    });
  }

  // A first-timer gets one door: the lair (a shop) means nothing with no souls in the
  // purse, and other modes mean nothing before the first one has been seen.
  const small: Array<{ label: string; sub?: string; pick: () => MenuAction }> = [];
  if (runs >= 2) small.push({ label: t('menu.modes'), pick: () => openPage(view, 'modes') });
  if (runs >= 1) {
    small.push({
      label: t('menu.lair'),
      sub: t('unit.souls', { n: Math.floor(meta.souls) }),
      pick: () => ({ kind: 'lair' }),
    });
  }
  if (runs >= 2) small.push({ label: t('menu.records'), pick: () => openPage(view, 'records') });
  small.push({ label: t('menu.settings'), pick: () => ({ kind: 'settings' }) });

  const w = Math.min(320, ui.width - 48);
  const x = (ui.width - w) / 2;
  const bigH = 52;
  const smallH = 42;
  const smallRows = Math.ceil(small.length / 2);
  const blockH =
    (resume ? bigH + GAP : 0) + bigH + (challenge ? GAP + 34 : 0) + 16 + smallRows * smallH + (smallRows - 1) * GAP;
  let y = Math.min(ui.height * 0.36, ui.height - blockH - 14);
  let action = NONE;

  if (resume) {
    const sub = t('menu.continueSub', { biome: t(`menu.biome.${resume.biome}`), room: resume.room });
    if (ui.button(rect(x, y, w, bigH), t('menu.continue'), { accent: PALETTE.blood, size: 18, sub, active: true })) {
      action = { kind: 'continue' };
    }
    y += bigH + GAP;
  }
  const rung = meta.selectedAscension;
  const newSub =
    rung > 0 ? t('menu.difficultySet', { level: rung, name: ascensionRungName(rung) }) : t('menu.newGameSub');
  if (
    ui.button(rect(x, y, w, bigH), t('menu.newGame'), { accent: PALETTE.blood, size: 18, sub: newSub, active: !resume })
  ) {
    action = { kind: 'new' };
  }
  y += bigH;

  // A friend's run, come by link, is why this player opened the game at all.
  if (challenge) {
    const label =
      challenge.kills !== null
        ? t('challenge.acceptKills', { seed: challenge.seed, n: challenge.kills })
        : t('challenge.accept', { seed: challenge.seed });
    if (ui.button(rect(x, y + GAP, w, 34), label, { accent: PALETTE.gold, size: 13 })) action = { kind: 'challenge' };
    y += GAP + 34;
  }
  y += 16;

  const half = (w - GAP) / 2;
  small.forEach((item, i) => {
    // An odd one out takes the whole row rather than leaving a hole beside it.
    const alone = i === small.length - 1 && i % 2 === 0;
    const bounds = rect(x + (i % 2) * (half + GAP), y + Math.floor(i / 2) * (smallH + GAP), alone ? w : half, smallH);
    if (ui.button(bounds, item.label.toUpperCase(), { accent: PALETTE.gold, size: 14, sub: item.sub })) action = item.pick();
  });

  return action;
}

function openPage(view: MenuView, page: MenuView['page']): MenuAction {
  view.page = page;
  return NONE;
}

interface Row {
  label: string;
  /** What it is, in a few words: a name alone told nobody what they were choosing. */
  sub: string;
  action: MenuAction;
  disabled?: boolean;
  /** A narrow button sharing the row. */
  side?: { label: string; action: MenuAction };
}

function drawModes(ui: Ui, meta: MetaProgress, view: MenuView, context: MenuContext): MenuAction {
  const rows: Row[] = [
    {
      label: t('menu.daily'),
      sub: dailySub(meta),
      action: { kind: 'daily' },
      ...(leaderboardAvailable() ? { side: { label: t('menu.board'), action: { kind: 'board' } as const } } : {}),
    },
    { label: t('menu.horde'), sub: t('menu.hordeSub'), action: { kind: 'horde' } },
    {
      label: t('menu.bossRush'),
      sub:
        meta.bossRush.bestDefeated > 0
          ? `${t('menu.bossRushSub')} · ${t('bossRush.menuSub', { n: meta.bossRush.bestDefeated, total: BOSS_RUSH_STAGES.length })}`
          : t('menu.bossRushSub'),
      action: { kind: 'bossRush' },
    },
  ];
  // A rung above zero is always the whole climb from the first land (see
  // `Game.beginRun`), so a later start is only there to pick on rung 0.
  if (meta.selectedAscension === 0) {
    for (const biome of [2, 3] as const) {
      if (meta.deepestBiomeReached < biome) continue;
      rows.push({ label: t(`menu.biome.${biome}`), sub: t('menu.biomeSub'), action: { kind: 'biome', biome } });
    }
  }
  if (meta.ascensionOpen) {
    const level = meta.selectedAscension;
    rows.push({
      label: t('menu.difficulty'),
      sub: level > 0 ? `${level}. ${ascensionRungName(level)}` : t('menu.difficultyNone'),
      action: { kind: 'ascension' },
    });
  }
  if (context.pact !== 'hidden') {
    const watching = context.pact === 'watching';
    rows.push({
      label: t('menu.pact'),
      sub: watching ? t('pact.watching') : t('menu.pactSub'),
      action: { kind: 'pact' },
      disabled: watching,
    });
  }
  rows.push({ label: t('challenge.menu'), sub: t('menu.seedSub'), action: { kind: 'seed' } });

  // The week's rule bends the daily and nothing else on this list, so it says so.
  return drawPage(ui, view, t('menu.modes'), rows, [`${t('menu.daily')} — ${t(`weekly.${weeklyModifier().id}.desc`)}`]);
}

function drawRecords(ui: Ui, meta: MetaProgress, view: MenuView): MenuAction {
  const quests = meta.todaysQuests();
  const done = quests.claimed.filter(Boolean).length;
  const known = BESTIARY_IDS.filter((id) => isEnemyKnown(meta.lifetime, id)).length;
  const nights = meta.streakToday();
  return drawPage(
    ui,
    view,
    t('menu.records'),
    [
      { label: t('menu.chronicle'), sub: t('menu.chronicleSub'), action: { kind: 'stats' } },
      {
        label: t('menu.trials'),
        sub:
          done < quests.ids.length
            ? t('menu.questsSub', { done, total: quests.ids.length })
            : `${meta.achievementCount} / ${meta.achievementTotal}`,
        action: { kind: 'trials' },
      },
      { label: t('menu.bestiary'), sub: `${known} / ${BESTIARY_IDS.length}`, action: { kind: 'bestiary' } },
    ],
    [
      // Nights in a row, and what tonight's first hunt pays for keeping it.
      meta.streak.day === dailyKey()
        ? t('streak.menuDone', { n: nights })
        : t('streak.menuOpen', { n: nights + 1, souls: streakReward(nights + 1) }),
      // What the map behind the title says, in words.
      t('ashes.line', { n: totalBurned(meta.ashes), towers: towersFallen(meta.lifetime.victories), total: ASHES.towers }),
    ],
  );
}

/** A titled list of rows with a way back. Splits into two columns where one is too tall. */
function drawPage(ui: Ui, view: MenuView, title: string, rows: Row[], notes: string[]): MenuAction {
  const rowH = 48;
  const headH = 48;
  const notesH = notes.length * 18 + 10;
  const backH = 38;
  const height = (count: number): number => headH + count * (rowH + GAP) + notesH + backH;
  const columns = height(rows.length) > ui.height - 24 ? 2 : 1;
  const lines = Math.ceil(rows.length / columns);

  const w = Math.min(columns === 2 ? 640 : 340, ui.width - 32);
  const colW = (w - GAP * (columns - 1)) / columns;
  const x = (ui.width - w) / 2;
  let y = Math.max(8, (ui.height - height(lines)) / 2);
  let action = NONE;

  ui.fittedText(title.toUpperCase(), ui.width / 2, y + 16, {
    size: 24,
    color: PALETTE.blood,
    align: 'center',
    baseline: 'middle',
    letterSpacing: 8,
    maxWidth: w,
  });
  y += headH;

  rows.forEach((row, i) => {
    const rx = x + Math.floor(i / lines) * (colW + GAP);
    const ry = y + (i % lines) * (rowH + GAP);
    const sideW = row.side ? 60 : 0;
    const mainW = colW - (sideW > 0 ? sideW + GAP : 0);
    const options = { accent: PALETTE.gold, size: 15, sub: row.sub, disabled: row.disabled };
    if (ui.button(rect(rx, ry, mainW, rowH), row.label.toUpperCase(), options)) action = row.action;
    if (row.side && ui.button(rect(rx + mainW + GAP, ry, sideW, rowH), row.side.label, { accent: PALETTE.gold, size: 12 })) {
      action = row.side.action;
    }
  });
  y += lines * (rowH + GAP);

  notes.forEach((note, i) => {
    ui.fittedText(note, ui.width / 2, y + 8 + i * 18, {
      size: 12,
      color: PALETTE.muted,
      align: 'center',
      baseline: 'middle',
      maxWidth: Math.min(ui.width - 24, 460),
      minScale: 0.7,
    });
  });
  y += notesH;

  if (ui.button(rect(ui.width / 2 - 80, y, 160, backH), t('common.back'), { accent: PALETTE.muted, size: 14 })) {
    view.page = 'main';
  }
  return action;
}

/** Starting over ends what could have been continued, so it is asked once. */
function drawConfirm(ui: Ui, view: MenuView, souls: boolean): MenuAction {
  const w = Math.min(380, ui.width - 48);
  const x = (ui.width - w) / 2;
  let y = ui.height / 2 - 90;

  ui.fittedText(t('menu.confirmTitle'), ui.width / 2, y, {
    size: 24,
    color: PALETTE.ink,
    align: 'center',
    baseline: 'middle',
    maxWidth: w,
  });
  y += 30;
  const body = souls ? `${t('menu.confirmBody')} ${t('menu.confirmSouls')}` : t('menu.confirmBody');
  y += ui.paragraph(body, x, y, w, { size: 14, color: PALETTE.muted, baseline: 'top' }) + 22;

  const half = (w - GAP) / 2;
  if (ui.button(rect(x, y, half, 46), t('challenge.cancel'), { accent: PALETTE.muted, size: 15 })) view.confirm = null;
  if (ui.button(rect(x + half + GAP, y, half, 46), t('menu.confirmYes'), { accent: PALETTE.blood, size: 15, active: true })) {
    return { kind: 'confirmed' };
  }
  return NONE;
}

/** The daily's line: what it is and how long it lasts, then the score to beat. */
function dailySub(meta: MetaProgress): string {
  const today = meta.todaysDaily();
  if (today.runs === 0) return t('menu.dailySub', { time: formatCountdown(secondsUntilNextDaily()) });
  if (today.victory) return t('daily.subVictory', { kills: today.bestKills });
  return t('daily.subPlayed', { rooms: today.bestRooms, kills: today.bestKills });
}
