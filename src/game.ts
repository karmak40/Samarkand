import { Capacitor } from '@capacitor/core';
import { Ambience } from './audio/ambience';
import { AudioEngine } from './audio/engine';
import { SoundBank } from './audio/sfx';
import {
  BOSS_RUSH_CONFIG,
  BOSS_RUSH_STAGES,
  BUILDING_HP_SCALE_PER_ROOM_INDEX,
  DOUBLE_SOULS_MIN_EARNED,
  HORDE_ENDLESS,
  HORDE_LEVELS,
  HORDE_TROPHY_CONFIG,
  HORDE_WAVE_CONFIG,
  INPUT_BUFFER_SECONDS,
  SECOND_BREATH_HEAL,
  SLOW_BELL_INTERVAL_SCALE,
  MONSTER_BURNING_GROUND,
  ON_KILL_EFFECTS,
  SYNERGY_TUNING,
  THRALL_TUNING,
} from './balance';
import { ActionBuffer } from './core/action-buffer';
import { type AdResult, type AdService, SimulatedAdService } from './core/ads';
import { type AdPlacement, type AnalyticsService, biomeTag, consentFrom, NoAnalytics, RecordingAnalytics, roomTag } from './core/analytics';
import { Camera } from './core/camera';
import { FramePacer } from './core/frame-pacer';
import { haptic, setHapticsEnabled } from './core/haptics';
import { type ActionName, Input } from './core/input';
import { clamp, TAU, type Vec2 } from './core/math';
import { RNG, seedFrom } from './core/rng';
import { Building } from './entities/building';
import { Human, HUMAN_ARCHETYPES, type HumanId } from './entities/human';
import { Thrall } from './entities/thrall';
import { Monster } from './entities/monster';
import { t } from './i18n';
import { type AchievementDef } from './progression/achievements';
import { getBoon } from './progression/boons';
import { dailyKey, dailySeed, seedLabel } from './progression/daily';
 import { ascensionEffects, type AscensionEffects } from './progression/ascension';
import { applyCurse, curseName, getCurse, rollCurses } from './progression/curses';
import { type BehaviorFlag } from './progression/stats';
import { drawMutations, getMutation, isEvolutionRoom, type Mutation } from './progression/evolution';
import { type ContentGate, OPEN_GATE } from './progression/gate';
import { nextGoal } from './progression/goal';
import { type CheckpointBuild, MetaProgress } from './progression/meta';
import { EFFECTS_SCALE, SHAKE_SCALE } from './progression/settings';
import { getCard, type SkillCard, SkillPool } from './progression/skills';
import { getSpecies, type Species } from './progression/species';
import { clearSuspendedRun, loadSuspendedRun, saveSuspendedRun, type SuspendedRun } from './progression/suspend';
import { stepRemainder } from './render/motion';
import { type FixedViewport, Renderer } from './render/renderer';
import { RunStats } from './stats/tracker';
import { drawHud } from './ui/hud';
import {
  drawBuildSheet,
  drawMenuBackdrop,
  drawCardSelect,
  drawLifetime,
  drawMutationSelect,
  drawPause,
  drawResults,
  newResultsView,
  type BoardSubmitState,
  type DoubleSoulsState,
  type ResultsView,
  drawBossSlain,
  drawRoomIntro,
  drawCenterBanner,
} from './ui/screens';
import {
  type CursedOffer,
  drawCursedAltar,
  drawMarket,
  drawRunMap,
  initMapViewState,
  type MapViewState,
  type MarketOffer,
} from './ui/run-screens';
import { drawAchievements } from './ui/achievements';
import { drawConsent } from './ui/consent';
import { drawAscensionMenu } from './ui/ascension';
import { type BestiaryView, drawBestiary, newBestiaryView } from './ui/bestiary';
import { drawHordeMenu } from './ui/horde';
import { drawLair, type LairTab } from './ui/lair';
import { drawReviveOffer, newReviveView, type ReviveView } from './ui/revive';
import { drawSettings, newSettingsView, type SettingsView } from './ui/settings';
import { drawTouchControls } from './ui/touch-hud';
import { PALETTE, Ui } from './ui/widgets';
import { generateHordeArena } from './world/hordegen';
import { type HordeEventKind, HordeEvents } from './world/hordeevents';
import { hordeDifficultyTier, isEliteWave, rollHordeWave } from './world/hordewaves';
import { CARNAGE, escapeTarget, messengersFor, planCrowd, settlementFalls } from './world/carnage';
import {
  afterNemesisSlain,
  afterNemesisWon,
  nemesisBounty,
  nemesisHpScale,
  nemesisName,
  newNemesis,
} from './progression/nemesis';
import { drawMenu, newMenuView } from './ui/menu';
import { drawTributeOffer } from './ui/tribute';
import { drawEvent, type EventView } from './ui/event';
import { pickEvent, resolveChoice, soulsFor } from './progression/events';
import { runEpithet } from './progression/epithet';
import { type Omen, OMEN_MIN_RUNS, omenFacts, omenFor } from './progression/omens';
import { openSeedEntry } from './ui/seed-entry';
import { type Challenge, challengeFromQuery, challengeLink } from './progression/challenge';
import { interstitialDue } from './core/ad-policy';
import { renderPostcard, sharePostcard } from './ui/postcard';
import { BIOME_ROOMS, generateRoom, type PlannedSpawn, type RoomPlan } from './world/roomgen';
 import {
  baselineOf,
  type Lesson,
  LESSON_DONE_SECONDS,
  type LessonBaseline,
  lessonComplete,
  nextLesson,
  relativeTo,
  STEPS,
  type TutorialContext,
} from './progression/tutorial';
import { fetchBoard, leaderboardAvailable, submitRun } from './core/leaderboard';
import { type BoardMode, type BoardResponse, hordeWeekKey } from './progression/board';
import { drawTrophies } from './progression/trophies';
import { type BoardView, drawBoard, newBoardView } from './ui/board';
import { getSkin } from './progression/skins';
import { type WeeklyModifier, weeklyModifierFor } from './progression/weekly';
import { keyLabel } from './ui/settings';
import { type CoachCard } from './ui/tutorial';
import { generateRunMap, isArenaNode, reachableFrom, type RunMap } from './world/runmap';
import { World } from './world/world';

/** Whole-run room count: three biomes, each `BIOME_ROOMS` deep, back to back. */
const TOTAL_DEPTHS = BIOME_ROOMS * 3;
const FIXED_STEP = 1 / 60;
const MAX_STEPS_PER_FRAME = 5;
/** Presses answered inside a simulation step, and so buffered rather than read per frame. */
const SIMULATION_ACTIONS: readonly ActionName[] = ['dash', 'rage'];

/** Consecutive failed frames before the game gives up on the current screen. */
const BROKEN_FRAME_LIMIT = 60;
const ROOM_INTRO_DURATION = 2.4;
/** How long the Carnage "settlement fell" banner stays up. */
const BANNER_SECONDS = 2.4;
/** The Dark Pact: free drafts it starts a hunt with, and the runs before it is offered. */
const PACT_CARDS = 2;
const PACT_MIN_RUNS = 3;

/**
 * The boss-kill beat, in real seconds. Simulation time is slowed for the first
 * part of it (see `bossKillTimeScale`) and the banner plays over all of it.
 */
const BOSS_KILL_DURATION = 2.8;
/** Simulation speed at the instant of the kill; eases back to 1 from here. */
const BOSS_KILL_MIN_TIME_SCALE = 0.12;
/** Real seconds held at the slowest speed before easing back. */
const BOSS_KILL_HOLD = 0.35;
/** Real seconds spent easing from the slowest speed back to normal. */
const BOSS_KILL_EASE = 1.5;

/** How close a relic must lie for the tutorial to point it out, in world units. */
const TUTORIAL_RELIC_SIGHT = 520;

/** Lessons whose wording differs on a touchscreen (they name a key otherwise). */
const TOUCH_WORDED_LESSONS = new Set(['move', 'attack', 'dash']);
function hasTouchVariant(id: string): boolean {
  return TOUCH_WORDED_LESSONS.has(id);
}
/** Seconds of total inactivity after which a room is force-cleared. */
const STALL_TIMEOUT = 45;

/**
 * Presentation knobs for reels mode (`?reels`, see `src/reels/`) — things a promo
 * video wants and a player never should. Inert at their defaults, and nothing in the
 * game itself ever changes them; only the reels controller does.
 */
export interface CinemaOptions {
  /** Reels mode is on at all: on-screen touch controls are never drawn. */
  active: boolean;
  /** No HUD, room titles or pause icon — just the arena. */
  hideHud: boolean;
  /** Multiplies real time before it reaches the simulation; below 1 is slow motion. */
  timeScale: number;
  /** The monster's health is topped up every tick, so a take is never cut short by death. */
  immortal: boolean;
  /**
   * Lay the HUD out as on a phone (touch hints, larger text) while still drawing no
   * stick or buttons — for store screenshots of the mobile game.
   */
  touchHud?: boolean;
}

/** A campaign-like run begun from the menu rather than continued. */
type FreshStart =
  | { kind: 'new' | 'pact' | 'daily' }
  | { kind: 'biome'; biome: 2 | 3 }
  | { kind: 'challenge'; challenge: Challenge };

type GameState =
  | 'menu'
  | 'lifetime'
  | 'lair'
  | 'trials'
  | 'board'
  | 'settings'
  | 'map'
  | 'playing'
  | 'cards'
  | 'trophy'
  | 'mutation'
  | 'market'
  | 'cursed'
  | 'event'
  | 'pause'
  | 'revive'
  | 'results'
  | 'hordeMenu'
  | 'ascension'
  | 'bestiary'
  | 'hordePlaying';

/**
 * Top-level game object: owns the loop, the state machine and the run lifecycle.
 *
 * The simulation is stepped at a fixed 60 Hz regardless of display refresh, and
 * rendering happens once per animation frame. Anything modal (cards, pause) simply
 * stops stepping the simulation while still drawing the frozen world behind it.
 */
export class Game {
  private readonly renderer: Renderer;
  private readonly input: Input;
  private readonly ui: Ui;
  private readonly camera = new Camera();
  private readonly meta = new MetaProgress();

  private readonly audio = new AudioEngine();
  private readonly sound = new SoundBank(this.audio);
  private readonly ambience = new Ambience(this.audio);
  /** Recent damage taken, decaying — one of the inputs to the ambience mix. */
  private heat = 0;
  /** Whether a boss is alive in the current room, refreshed once per `step()`. */
  private bossAlive = false;

  /**
   * Rewarded-video revive.
   *
   * `ads` is injected rather than constructed here: which SDK it wraps, if any, is
   * decided once at boot in `main.ts` by which portal the build is going to, and
   * `Game` has no business knowing that. `reviveAdUsed` caps the offer at once per
   * run — a comeback offered after every death would cost the roguelite its stakes,
   * so it exists only for the one death that would otherwise end the run outright.
   */
  private readonly ads: AdService;
  private reviveAdUsed = false;
  /** The daily leaderboard screen, the day it shows, and where Back leads. */
  private readonly boardView: BoardView = newBoardView();
  private boardDay = '';
  private boardReturn: GameState = 'menu';
  /** A finished daily's way onto the board, and the board it came back with. */
  private boardSubmit: BoardSubmitState = { phase: 'none', rank: null, total: 0 };
  private boardSubmitted: BoardResponse | null = null;
  /** The UTC day a daily hunt belongs to — fixed at its start, so midnight can't move it. */
  private dailyDay = '';

  /** The week's rule, while a daily hunt is being played under it. */
  private weekly: WeeklyModifier | null = null;
  /** The results screen's "double the souls for an ad" offer, per finished run. */
  private doubleSouls: DoubleSoulsState = 'none';
  /**
   * The Carnage experiment is live in this room (`world/carnage.ts`). Latched when a
   * campaign room loads, so flipping the setting mid-fight changes nothing until the
   * next room; every other kind of arena clears it.
   */
  private carnageRoom = false;
  /** This campaign run ends at the first land's lord (settings → short hunt). */
  private shortHunt = false;
  /** Whether this run's lands carry omens, and the one over the current land. */
  private omensOn = false;
  private omen: Omen | null = null;
  private omenSource = '';
  private omenAnnounce = false;
  /** Civilians the settlement started with, crowd included — the fall rule's measure. */
  private civiliansAtStart = 0;
  /** Carnage's centre-screen banner: what it says and how long it has left. */
  private banner = { title: '', sub: '', color: '#d8343c', timer: 0 };
  /** Carnage: the hunter, while he is in the room. */
  private nemesisHuman: Human | null = null;
  private nemesisMetThisRun = false;
  private nemesisSlainThisRun = false;
  /** The name this run earned (`progression/epithet.ts`), fixed when it is scored. */
  private runEpithetId = 'nameless';
  /** The ×2 offer on the cult's tribute. */
  private tributeAd: 'none' | 'offer' | 'watching' = 'none';
  /** Interstitial pacing for this session — see `core/ad-policy.ts`. */
  private runsSinceInterstitial = 0;
  private lastInterstitialMs = Number.NEGATIVE_INFINITY;
  private interstitialPlaying = false;
  private roomKillsAtStart = 0;
  /** Carnage: seconds into the current room, for the alarm's fallback. */
  private carnageRoomTime = 0;
  /** Carnage: the alarm went up and the messengers set off. */
  private alarmRaised = false;
  /** Carnage: messengers who got through, waiting for the next settlement to hear them. */
  private warnings = 0;
  /** Carnage foretaste: lent this room, taken back when it falls. */
  private foretasteActive = false;
  /** Dev: force the foretaste on the next campaign room whatever the profile. */
  private foretasteForced = false;

  /**
   * Play statistics — injected for the same reason `ads` is. The progression path of
   * the room being fought (`campaign › biome1 › room04`) is kept while a room is live,
   * so the room that ends a run can be reported as the one that failed.
   */
  private readonly analytics: AnalyticsService;
  private roomProgress: string[] | null = null;
  /** Set when the player walks out (pause → menu), so the run is reported as quit, not lost. */
  private quitting = false;
  private readonly reviveView: ReviveView = newReviveView();
  /** Seconds spent in the revive offer, for the "ad playing" pulse. */
  private reviveElapsed = 0;

  private state: GameState = 'menu';
  readonly cinema: CinemaOptions = { active: false, hideHud: false, timeScale: 1, immortal: false };
  /** Toggled with Tab during play. */
  private showBuildSheet = false;

  // --- run state ------------------------------------------------------------
  private world!: World;
  private monster!: Monster;
  private tracker!: RunStats;
  private skillPool!: SkillPool;
  private runRng!: RNG;

  // --- run map --------------------------------------------------------------
  private runMap!: RunMap;
  /** Where the player stands. Null before the first stop is chosen. */
  private currentNodeId: number | null = null;
  private readonly visitedNodes = new Set<number>();
  /** Arena plans keyed by node id — only fighting stops need one. */
  private plansByNode = new Map<number, RoomPlan>();
  /**
   * The plan for whichever arena is actually live right now, set by `enterArena`.
   * The campaign looks its plan up from `plansByNode`/`currentNodeId`, but Horde
   * has neither — this field is what `currentPlan` actually reads, for both.
   */
  private activePlan: RoomPlan | null = null;
  private mapTime = 0;
  /** Which biome's content (roster, terrain, boss) the active map uses. */
  private biome: 1 | 2 | 3 = 1;
  /**
   * Depth offset added to `this.runMap`'s own node depths (which always start at 0
   * again for every biome) for every difficulty curve and for `roomIndex`.
   *
   * Continuing naturally into the war-camp after the first biome's boss keeps this
   * at `BIOME_ROOMS`, so the climb never resets — the player is already built up for
   * it. Starting the war-camp directly from the menu keeps it at 0 instead: nothing
   * has been earned yet, so the ramp has to be as gentle as the first biome's own.
   */
  private difficultyBase = 0;
  /** This run's total room count, for the HUD and for `generateRoom`'s pacing. */
  private totalRunRooms = TOTAL_DEPTHS;
  /**
   * How many of `biome`'s own layers were skipped generating a shortened map to
   * resume from a checkpoint. Zero on a normal run. Added to a node's own depth
   * to get its true depth within the biome, since the map itself only ever
   * counts from 0 — `difficultyBase` can't be reused for this, as it also
   * carries the war-camp's continuation offset for the *whole run's* numbering.
   */
  private biomeStartDepth = 0;
  /** `runRng`'s state as the current biome was generated — see `SuspendedRun`. */
  private biomeRngState = 0;

  // --- suspended run ----------------------------------------------------------
  /**
   * The campaign run the OS may have killed us in the middle of, read once at boot
   * and kept current as it is rewritten — the title screen offers it instead of a
   * new hunt. See `progression/suspend.ts`.
   */
  private suspended: SuspendedRun | null = loadSuspendedRun();
  /** Whether this visit to the map has already been written down. */
  private suspendWrittenOnMap = false;
  /** Max health bought at the market this run, replayed on resume. */
  private marketMaxHp: number[] = [];

  // --- horde mode -------------------------------------------------------------
  /** Non-null exactly while a Horde run is active; also the level being attempted. */
  private hordeLevel: number | null = null;
  private hordeElapsed = 0;
  private hordeWaveNumber = 0;
  /** Counts down to the next wave; a fresh wave resets it, not zeroes it. */
  private hordeSpawnTimer = 0;
  /** True for the last `warningLeadSeconds` before a wave lands — pulses the HUD. */
  private hordeWarning = false;
  /** Whether the wave currently being warned about (or just spawned) is an elite one. */
  private hordeWarningElite = false;
  private hordeSpawnPoints: Vec2[] = [];
  private hordeTargetSeconds = 0;
  /** Which tab and scroll offset the Horde level-select screen is showing. */
  private readonly hordeMenuView = { scroll: 0 };
  /** Whether the Horde run just scored beat an earlier attempt on its arena. */
  private hordeNewRecord = false;
  /** Convoys, bombardments and flanks — see `world/hordeevents.ts`. */
  private hordeEvents = new HordeEvents();
  /** The champions of the last elite wave; wiping them out earns a trophy choice. */
  private hordeChampions: Human[] = [];
  /** The trophies on offer while `state === 'trophy'`. */
  private pendingTrophies: SkillCard[] = [];

  // --- boss rush --------------------------------------------------------------
  /** Non-null exactly while a boss rush is active: the stage being fought. */
  private bossRushStage: number | null = null;
  /** Bosses felled this rush. */
  private bossRushDefeated = 0;
  /** Whether the boss rush just scored beat the best one. */
  private bossRushNewRecord = false;
  /**
   * Where a level draft returns once spent, when it was opened before a fight
   * rather than at the portal after one — the boss rush drafts going in.
   */
  private draftResumeState: GameState | null = null;

  /** Which board the board screen shows, and the run's board, for the results. */
  private boardMode: BoardMode = 'daily';

  /** The ascension rung this run is played on, folded into its effects. */
  private ascension: AscensionEffects = ascensionEffects(0);
  /** The rung the run just scored opened, for the results screen; null if none. */
  private ascensionOpened: number | null = null;
  /** Scroll offset of the ascension ladder screen. */
  private readonly ascensionView = { scroll: 0 };
  /** Scroll and open page of the bestiary. */
  private readonly bestiaryView: BestiaryView = newBestiaryView();
  /** Scroll offset of the chronicle when it stacks into one column. */
  private readonly lifetimeView = { scroll: 0 };

  private marketOffers: MarketOffer[] = [];
  private cursedOffers: CursedOffer[] = [];
  /** The event stop on screen, and what it has promised in drafts once left. */
  private eventView: EventView | null = null;
  private eventDrafts = 0;
  /** Events shown this run, so a run does not meet the same scene twice. */
  private readonly eventsSeen = new Set<string>();
  private eventMaxHp: number[] = [];
  /** Where to return after a nested card draft (the market sells one). */
  private cardsReturnState: GameState | null = null;

  /** Depth of the current stop; drives every difficulty curve. */
  private roomIndex = 0;
  private humansAtRoomStart = 0;
  private roomIntroTimer = 0;
  /**
   * `tracker.elapsed` the moment the player first proved they'd read the
   * opening control hint — moved a real distance and landed a hit — or null
   * while that's still unproven. Drives the hint's fade-out in `drawHints`:
   * someone who gets it in three seconds shouldn't have it hanging around for
   * fourteen, and someone still fumbling at fourteen shouldn't lose it either.
   */
  /** The tutorial lesson on screen, with what it needs to judge "done". */
  private lesson: Lesson | null = null;
  private lessonShownFor = 0;
  private lessonBase: LessonBaseline | null = null;
  /** Seconds left on the "done" confirmation of the lesson just finished. */
  private lessonDoneFor = 0;
  private exitReady = false;
  /** Whether this room's reinforcement wave (if it rolled one) has already marched in. */
  private reinforcementsSpawned = false;
  /** Inactivity tracking for the anti-softlock guard. */
  private stallTimer = 0;
  private stallDamageMark = 0;
  private stallKillMark = 0;
  private soulsAtRunStart = 0;
  /** Whether this run is on the shared daily seed. */
  private isDailyRun = false;
  /** Trials the finished run just earned, shown on the results screen. */
  private earnedTrials: readonly AchievementDef[] = [];

  private pendingCards: SkillCard[] = [];
  private pendingMutations: Mutation[] = [];
  /** Whether the market's ad-gated reroll is currently waiting on `showRewardedAd()`. */
  private cardAdRerollPending = false;
  /**
   * Whether this market draft has already had its one ad reroll. Without a cap, a
   * free reroll that is always there turns the souls-priced one next to it into a
   * button nobody presses — watch ads until the right card comes up. Reset per draft,
   * not per run: every draft the market sells gets its own one.
   */
  private cardAdRerollUsed = false;

  private hurtFlash = 0;
  /** Real seconds since the last boss fell, or null outside the boss-kill beat. */
  private bossKillElapsed: number | null = null;
  private bossKillName = '';
  private bossKillColor = '#ffe9a8';
  private lastHp = 0;
  private menuTime = 0;
  private readonly menuView = newMenuView();
  /** The start waiting behind the menu's "start over?" question. */
  private pendingStart: FreshStart | null = null;
  /** Which tab and scroll offset the lair screen is showing. */
  private readonly lairView: { category: LairTab; scroll: number } = {
    category: 'card',
    scroll: 0,
  };
  private readonly trialsView = { scroll: 0 };
  /** Pan/drag state for the run map — persists across screen visits within a run. */
  private readonly mapView: MapViewState = initMapViewState();
  private readonly settingsView: SettingsView = newSettingsView();
  private readonly resultsView: ResultsView = newResultsView();
  /** Where 'back' returns to: the title screen, or the paused run it was opened from. */
  private settingsReturnState: GameState = 'menu';
  /**
   * Where resuming from pause goes back to.
   *
   * Pause used to be reachable only from 'playing', so resuming could just say so.
   * The map, the market and the cursed altar had no way back to the title screen at
   * all — picking a destination was the only button on the whole screen — so pause
   * opens from there too now, and needs to remember which of the four it interrupted.
   */
  private pauseReturnState: GameState = 'playing';

  // --- loop -----------------------------------------------------------------
  private accumulator = 0;
  private readonly pacer = new FramePacer();
  /** Dash and rage presses, held until a simulation step can answer them. */
  private readonly actions = new ActionBuffer<ActionName>(INPUT_BUFFER_SECONDS);
  private lastFrameMs = 0;
  private running = false;

  // ---- frame health --------------------------------------------------------
  /** Total frames lost to an exception this session. Surfaced in debugSnapshot. */
  private frameErrors = 0;
  private consecutiveFrameErrors = 0;
  /** Last failure text, so a fault repeating every frame is logged once. */
  private lastFrameError = '';

  /** Smoothed cost of a frame in milliseconds, for the optional readout. */
  private frameCostMs = 0;
  /** The last frame's update+draw time, unsmoothed — what `?bench` collects. */
  lastFrameCostMs = 0;

  constructor(
    canvas: HTMLCanvasElement,
    ads: AdService = new SimulatedAdService(),
    analytics: AnalyticsService = new NoAnalytics(),
  ) {
    this.ads = ads;
    this.analytics = analytics;
    this.meta.onPurchase = (unlockId, price) => analytics.resource('sink', 'souls', price, 'unlock', unlockId);
    this.renderer = new Renderer(canvas);
    this.input = new Input(canvas);
    this.ui = new Ui(this.renderer.ctx);
    this.ui.sound = this.sound;

    window.addEventListener('resize', () => this.renderer.resize());

    // Browsers only let audio start inside a user gesture. Listen for the first of
    // any kind, then restore the player's saved volume.
    const unlock = (): void => {
      this.audio.unlock();
      this.audio.setVolume(this.meta.volume);
      this.audio.setMuted(this.meta.muted);
      this.ambience.start();
    };
    for (const event of ['pointerdown', 'keydown'] as const) {
      window.addEventListener(event, unlock, { passive: true });
    }

    this.watchFocus();
    // Whatever the cult gathered while the game was closed. Reels mode records takes, not players.
    if (!this.cinema.active) this.meta.collectTribute(Date.now());
    if (!this.cinema.active) this.pendingChallenge = challengeFromQuery(window.location.search);
    this.input.setBindings(this.meta.settings.bindings);
  }

  /**
   * Push the player's settings into the systems that obey them.
   *
   * Once a frame rather than on change: the particle system and the floating text
   * belong to the world, and a new world is built for every run. Pushing on change
   * alone would silently drop the settings the moment a run started.
   */
  private applySettings(): void {
    const settings = this.meta.settings;
    this.camera.shakeScale = SHAKE_SCALE[settings.shake];
    // A phone is read at arm's length: nothing smaller than this, see `Ui.minTextSize`.
    this.ui.minTextSize = this.touchActive() ? 11 : 0;
    setHapticsEnabled(settings.haptics && !this.cinema.active);
    this.input.setLeftHanded(settings.leftHanded);
    // Takes shot for a promo video aren't play — reels mode never reports.
    this.analytics.setConsent(this.cinema.active ? 'denied' : consentFrom(settings.analyticsAsked, settings.analytics));
    this.renderer.closeCamera = this.carnageRoom;
    this.monster?.setGrowsWithLevel(this.carnageRoom);

    if (this.world) {
      this.world.particles.densityScale = EFFECTS_SCALE[settings.effects];
      this.world.texts.showDamageNumbers = settings.damageNumbers;
    }
  }

  /**
   * Pause the run when the player stops looking at it.
   *
   * `blur` is the one that matters. A hidden tab is already safe — browsers throttle
   * `requestAnimationFrame` to a halt on it — but a window merely covered by another,
   * or sitting on a second monitor, keeps running at full speed with nobody at the
   * keyboard. Input drops its held keys on blur, so the monster stops moving and then
   * stands there being shot. `visibilitychange` is handled too, for the mobile
   * browsers that fire it without a blur.
   *
   * Resuming is left to the player. Dropping someone straight back into a fight they
   * were not watching is how you lose a run to a phone call.
   */
  private watchFocus(): void {
    const pause = (): void => {
      if (this.state === 'playing' || this.state === 'hordePlaying') {
        this.pauseReturnState = this.state;
        this.state = 'pause';
      }
    };

    window.addEventListener('blur', pause);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        pause();
        // The cult counts from the moment the player left, not from the last save.
        this.meta.lastSeen = Date.now();
        this.meta.save();
      } else {
        this.meta.collectTribute(Date.now());
      }
    });

    // Coming back after minutes away, the first delta would be that whole gap. It is
    // clamped anyway, but restarting the clock keeps the resumed frame honest.
    window.addEventListener('focus', () => {
      this.lastFrameMs = performance.now();
    });
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrameMs = performance.now();
    requestAnimationFrame(this.frame);
  }

  // ---- run lifecycle -------------------------------------------------------

  /**
   * Everything a run needs reset before it, shared by the campaign and Horde: a
   * fresh RNG/tracker/skill pool, a fresh world and monster, every piece of
   * transient run state. What differs between the two starts *after* this —
   * `beginRun` goes on to pick a biome/map, `beginHordeRun` a single arena.
   */
  private resetRunState(seed: number, daily: boolean, species: Species = this.meta.species): void {
    this.ads.notifyGameplayStart();
    Object.assign(this.menuView, newMenuView());
    this.pendingStart = null;
    this.isDailyRun = daily;
    this.shortHunt = false;
    this.omensOn = false;
    this.omen = null;
    this.giftDrafts = 0;
    this.eventsSeen.clear();
    this.eventMaxHp = [];
    this.eventView = null;
    this.eventDrafts = 0;
    this.challengeRun = null;
    this.earnedTrials = [];
    this.runRng = new RNG(seed);
    this.tracker = new RunStats(seed);
    this.skillPool = new SkillPool(this.runRng.fork(), this.contentGate);

    this.world = new World(this.runRng.fork(), this.tracker, this.camera, this.sound);
    this.monster = new Monster(0, 0, species);
    this.monster.setSkin(getSkin(this.meta.skinId)?.colors ?? null);
    this.monster.syncMaxHp(true);
    this.monster.hp = this.monster.maxHp;
    this.world.monster = this.monster;
    this.world.contentGate = this.contentGate;
    this.soulsAtRunStart = 0;
    this.marketMaxHp = [];
    this.suspendWrittenOnMap = false;

    this.installWorldHooks();

    this.pendingCards = [];
    this.pendingMutations = [];
    this.pendingTrophies = [];
    this.cardsReturnState = null;
    this.draftResumeState = null;
    this.hordeLevel = null;
    this.bossRushStage = null;
    this.hordeEvents = new HordeEvents();
    this.hordeChampions = [];
    this.cardAdRerollPending = false;
    this.cardAdRerollUsed = false;
    Object.assign(this.mapView, initMapViewState());
    this.hurtFlash = 0;
    this.bossKillElapsed = null;
    this.lesson = null;
    this.lessonDoneFor = 0;
    this.reviveAdUsed = false;
    this.warnings = 0;
    this.foretasteActive = false;
    this.monster?.setForetaste(false);
    this.nemesisHuman = null;
    this.nemesisMetThisRun = false;
    this.nemesisSlainThisRun = false;
    this.reviveView.phase = 'offer';
    this.roomProgress = null;
    this.quitting = false;
    // Every mode starts on the plain rung; only `beginRun` climbs the ladder.
    this.ascension = ascensionEffects(0);
    this.weekly = null;
    this.ascensionOpened = null;
  }

  /**
   * What may be offered in this run.
   *
   * Normally what the profile has bought. A daily offers everything to everybody: it
   * ranks players against each other, and the same seed has to put the same cards in
   * front of somebody's first hunt as in front of their hundredth.
   */
  private get contentGate(): ContentGate {
    return this.isDailyRun ? OPEN_GATE : this.meta;
  }

  /** The top level of every progression path: which mode this run is. */
  private get runMode(): 'campaign' | 'daily' | 'horde' | 'bossrush' {
    if (this.bossRushStage !== null) return 'bossrush';
    return this.hordeLevel !== null ? 'horde' : this.isDailyRun ? 'daily' : 'campaign';
  }

  /** Whether the Horde run in progress is the endless arena. */
  private get hordeEndless(): boolean {
    return this.hordeLevel === HORDE_ENDLESS.level;
  }

  /** Progression path of the run as a whole — `campaign`, or `horde › level3`. */
  private get runProgress(): string[] {
    if (this.hordeLevel !== null) return ['horde', this.hordeEndless ? 'endless' : `level${this.hordeLevel}`];
    return [this.runMode];
  }

  private reportRunStart(): void {
    this.analytics.progression('start', this.runProgress);
    const where = this.hordeLevel !== null || this.bossRushStage !== null ? 'arena' : biomeTag(this.biome);
    this.analytics.design(['run', 'start', this.runMode, this.meta.speciesId, where]);
    if (this.ascension.level > 0) this.analytics.design(['run', 'ascension', `rung${this.ascension.level}`]);
    if (this.weekly) this.analytics.design(['run', 'weekly', this.weekly.id]);
  }

  /**
   * Start a campaign run.
   *
   * Everything random in a run is forked from this one seed, so passing the daily
   * seed is all it takes to give every player the identical run — the map, the
   * settlements, the relics and the order cards come up in.
   */
  /** `plain`: from the very start whatever the profile prefers — a friend's seed. */
  private beginRun(seed = (Math.random() * 0xffffffff) >>> 0, daily = false, plain = false): void {
    this.resetRunState(seed, daily);
    // A daily is the same for everyone, so it is always the full climb.
    this.shortHunt = !daily && this.meta.settings.shortHunt && !this.cinema.active;
    // A friend's seed carries its omens whoever plays it; otherwise the first few
    // hunts learn the plain rules before the lands start bending them.
    this.omensOn = !daily && !this.cinema.active && (plain || this.meta.lifetime.runs >= OMEN_MIN_RUNS);
    this.hordeLevel = null;
    // A daily is compared against every other player on the same seed, so it is
    // always played on the plain rung, whatever the ladder is set to.
    if (!daily) this.applyAscension(plain ? 0 : this.meta.selectedAscension);
    else {
      this.dailyDay = dailyKey();
      this.applyWeekly(weeklyModifierFor(this.dailyDay));
    }

    // A checkpoint taken on another rung, or kept while the rung forbids them,
    // is not a head start this run may take — and left in place it would block
    // this run's own checkpoints, which only ever move forward.
    if (!daily && !plain && this.meta.hasCheckpoint && !this.meta.canResumeCheckpoint) this.meta.clearCheckpoint();

    // A daily always starts at the true beginning regardless of a pending
    // checkpoint or a preferred biome. Everything else resumes from wherever the last non-victorious
    // run's third room landed, same reasoning as the biome preference below:
    // asking the player to re-clear ground they already paid for in blood would
    // be friction, not a decision.
    if (!daily && !plain && this.meta.canResumeCheckpoint) {
      const startDepth = Math.min(this.meta.checkpointDepth, BIOME_ROOMS - 2);
      const base = (this.meta.checkpointBiome - 1) * BIOME_ROOMS + startDepth;
      this.generateBiome(this.meta.checkpointBiome, base, TOTAL_DEPTHS, startDepth);
      // A fresh level-1 body thrown at a room this deep would be fighting a
      // roster tuned for whatever the run had already grown into — replay the
      // build the checkpoint was taken with rather than just its depth.
      if (this.meta.checkpointBuild) this.applyCheckpointBuild(this.meta.checkpointBuild);
    } else if (!daily && !plain && this.meta.selectedStartBiome >= 2 && this.ascension.level === 0) {
      // (A rung above zero is always the whole climb from the first biome: the
      // ladder measures a full campaign, not its last act.)
      // Biomes reached in a past run are a standing preference, same as the
      // starting body — asking again before every hunt would be friction, not a
      // decision. Chosen directly rather than continued into, a later biome is
      // its own short run: a fresh difficulty ramp and its own ending, not the
      // back half of a longer one the player never played the front half of.
      this.generateBiome(this.meta.selectedStartBiome as 1 | 2 | 3, 0, BIOME_ROOMS);
    } else {
      // The first biome's map and every arena behind it come from the seed, so a
      // run is fully reproducible — including which branches were on offer.
      this.generateBiome(1, 0, this.shortHunt ? BIOME_ROOMS : TOTAL_DEPTHS);
    }
    this.reportRunStart();
  }

  /**
   * Put the run on an ascension rung: the tracker remembers it, the monster takes
   * its leaner harvest and frailer body. The rest — tougher humans, fuller rooms,
   * dearer markets — reads `this.ascension` where those are built.
   */
  private applyAscension(level: number): void {
    const effects = ascensionEffects(level);
    this.ascension = effects;
    this.tracker.ascension = effects.level;
    this.monster.soulGainMultiplier = effects.soulGain;
    if (effects.monsterMaxHp !== 0) {
      this.monster.stats.addModifier({ key: 'maxHp', mult: effects.monsterMaxHp, source: t('ascension.source', { n: effects.level }) });
      this.monster.syncMaxHp(true);
      this.monster.hp = this.monster.maxHp;
    }
  }

  /**
   * Put a daily hunt under the week's rule (see `progression/weekly.ts`). Rides on
   * the same effects object as the ladder — a daily is always on the plain rung, so
   * the two never meet — plus stat modifiers on the monster.
   */
  private applyWeekly(m: WeeklyModifier): void {
    this.weekly = m;
    this.ascension = {
      ...this.ascension,
      enemyHp: m.enemyHp ?? 1,
      enemyDamage: m.enemyDamage ?? 1,
      enemyBudget: m.enemyBudget ?? 1,
      soulReward: m.soulReward ?? 1,
    };
    if (m.monster && m.monster.length > 0) {
      const source = t('weekly.source');
      for (const mod of m.monster) this.monster.stats.addModifier({ ...mod, source });
      this.monster.syncMaxHp(true);
      this.monster.hp = this.monster.maxHp;
    }
  }

  /**
   * Put the land under its omen (or none), lifting the last land's first. Enemy
   * health, damage and head count are read where humans and rooms are built; the
   * monster's share is stat modifiers under the omen's name and a soul multiplier.
   */
  private applyOmen(omen: Omen | null): void {
    const previous = this.omen;
    if (previous) {
      this.monster.stats.removeBySource(this.omenSource);
      this.monster.soulGainMultiplier /= previous.soulGain ?? 1;
    }
    this.omen = omen;
    if (!omen) {
      if (previous) this.monster.syncMaxHp(false);
      return;
    }
    this.omenSource = t('omen.source', { name: t(`omen.${omen.id}.name`) });
    this.monster.soulGainMultiplier *= omen.soulGain ?? 1;
    for (const mod of omen.monster ?? []) this.monster.stats.addModifier({ ...mod, source: this.omenSource });
    this.monster.syncMaxHp(false);
    this.omenAnnounce = true;
    this.analytics.design(['run', 'omen', omen.id]);
  }

  private omenFactsLine(omen: Omen): string {
    return omenFacts(omen)
      .map((f) => t(`omen.fact.${f.key}`, { v: f.n > 0 ? `+${f.n}%` : `−${-f.n}%` }))
      .join(' · ');
  }

  /** A human built for this run: its depth's strength, plus the rung's. */
  private makeHuman(id: HumanId, x: number, y: number, tier: number): Human {
    const human = new Human(id, x, y, tier);
    this.tracker.recordEncounter(id);
    const a = this.ascension;
    const hp = a.enemyHp * (this.omen?.enemyHp ?? 1);
    const damage = a.enemyDamage * (this.omen?.enemyDamage ?? 1);
    if (hp !== 1 || damage !== 1 || a.bossHp !== 1) {
      human.strengthen(hp * (human.archetype.role === 'boss' ? a.bossHp : 1), damage);
    }
    return human;
  }

  /**
   * Generate one biome's map and pre-build every arena behind it.
   *
   * Called once at the start of a run, and again — without ending the run —
   * whenever the first biome's boss falls and the war-camp opens up, so the second
   * biome is exactly as reproducible from the seed as the first.
   *
   * `difficultyBase` is added to the biome's own node depths (which always start
   * at 0) for every difficulty curve and for `roomIndex`; `totalRunRooms` is this
   * run's whole length, for the HUD and for `generateRoom`'s pacing. Continuing
   * naturally into the war-camp passes `BIOME_ROOMS`/`TOTAL_DEPTHS` so the climb
   * started in the first biome keeps going; starting the war-camp directly from
   * the menu passes `0`/`BIOME_ROOMS` so it ramps up fresh, like a short run of
   * its own.
   *
   * `startDepth` shortens the generated map by that many layers when resuming
   * from a checkpoint — the player re-enters mid-climb, so there is that much
   * less of this biome left to walk. Zero (the default) generates the whole
   * thing, same as ever.
   */
  private generateBiome(biome: 1 | 2 | 3, difficultyBase: number, totalRunRooms: number, startDepth = 0): void {
    this.biome = biome;
    this.difficultyBase = difficultyBase;
    this.totalRunRooms = totalRunRooms;
    this.biomeStartDepth = startDepth;
    this.biomeRngState = this.runRng.getState();
    this.applyOmen(this.omensOn ? omenFor(this.runRng.seed, biome) : null);
    this.runMap = generateRunMap(BIOME_ROOMS - startDepth, this.runRng.fork());

    const planRng = this.runRng.fork();
    const budget = this.ascension.enemyBudget * (this.omen?.enemyBudget ?? 1);
    this.plansByNode = new Map();
    for (const node of this.runMap.nodes) {
      if (!isArenaNode(node.kind)) continue;
      const request = node.kind === 'boss' ? 'boss' : node.kind === 'elite' ? 'elite' : 'battle';
      this.plansByNode.set(
        node.id,
        generateRoom(difficultyBase + node.depth, planRng, request, biome, {
          enemyBudget: budget !== 1 ? budget : undefined,
          reinforcementChance: this.ascension.reinforcementChance ?? undefined,
        }),
      );
    }

    this.currentNodeId = null;
    this.visitedNodes.clear();
    this.roomIndex = difficultyBase;
    this.mapTime = 0;

    // The map opens as soon as it's ready: the very first stop is already a choice
    // of one, same as the run's own opening.
    this.state = 'map';
  }

  /**
   * Walk on into the next biome of the same run.
   *
   * Its map gets a sequence of its own first. `runRng` also rolls mutations and curses,
   * so where it stands by now depends on which altars were visited — and the same seed
   * would open onto a different second act for everyone who took another road.
   *
   * Done here and not in `generateBiome`, because resuming a run regenerates its biome
   * from the state saved with it.
   */
  private climbInto(biome: 2 | 3): void {
    this.runRng.setState(seedFrom(`${this.runRng.seed}:biome${biome}`));
    this.generateBiome(biome, BIOME_ROOMS * (biome - 1), TOTAL_DEPTHS);
  }

  /**
   * Start a Horde run: one arena, a live wave spawner instead of a map, and no
   * portal — see `checkHordeProgress`/`enterArena`.
   */
  private beginHordeRun(level: number): void {
    this.resetRunState((Math.random() * 0xffffffff) >>> 0, false);
    this.hordeLevel = level;
    this.hordeElapsed = 0;
    this.hordeWaveNumber = 0;
    // Starts at the warning lead rather than zero: even the first wave gets a beat
    // of "brace yourself" instead of landing the instant the arena appears.
    this.hordeSpawnTimer = HORDE_WAVE_CONFIG.warningLeadSeconds;
    this.hordeWarning = false;
    this.hordeWarningElite = false;
    // The endless arena has no target: only death ends it.
    this.hordeTargetSeconds =
      level === HORDE_ENDLESS.level ? Infinity : HORDE_LEVELS.find((l) => l.level === level)?.targetSeconds ?? 0;

    const { plan, spawnPoints } = generateHordeArena(level, this.runRng.fork());
    this.hordeSpawnPoints = spawnPoints;
    this.enterArena(plan, Math.floor(hordeDifficultyTier(0, level)));
    this.state = 'hordePlaying';
    this.reportRunStart();
  }

  // ---- boss rush -------------------------------------------------------------

  /**
   * Start a boss rush: every boss in campaign order (`BOSS_RUSH_STAGES`), each in a
   * boss arena of its own biome. The body arrives with a few levels banked and
   * drafts them before the first fight; see `advanceBossRush` for what happens
   * between bosses.
   */
  private beginBossRush(stage = 0): void {
    this.resetRunState((Math.random() * 0xffffffff) >>> 0, false);
    this.bossRushStage = 0;
    this.bossRushDefeated = 0;
    this.totalRunRooms = BOSS_RUSH_STAGES.length;
    // A rush body arrives without a biome behind it — see `BOSS_RUSH_CONFIG`.
    this.ascension = { ...this.ascension, enemyDamage: BOSS_RUSH_CONFIG.enemyDamage, bossHp: BOSS_RUSH_CONFIG.bossHp };
    this.monster.stats.addModifier({ key: 'maxHp', flat: BOSS_RUSH_CONFIG.monsterMaxHpBonus, source: t('bossRush.source') });
    this.monster.syncMaxHp(true);
    this.monster.hp = this.monster.maxHp;
    // A debug start further in gets the levels the earlier bosses would have paid.
    this.bankLevels(BOSS_RUSH_CONFIG.startLevels + stage * (BOSS_RUSH_CONFIG.levelsPerBoss + 1));
    this.bossRushDefeated = stage;
    this.enterBossRushStage(stage);
    this.reportRunStart();
  }

  /** Grant levels without the souls behind them: drafted like any banked level. */
  private bankLevels(n: number): void {
    this.monster.level += n;
    this.monster.pendingLevels += n;
  }

  /** Build stage `index`'s arena and drop the monster in, drafting any banked levels first. */
  private enterBossRushStage(index: number): void {
    const stage = BOSS_RUSH_STAGES[index];
    if (!stage) return;
    this.bossRushStage = index;
    this.biome = stage.biome;
    const rolled = generateRoom(stage.depth, this.runRng.fork(), 'boss', stage.biome, { bossId: stage.boss });
    // The boss alone. A campaign boss room's garrison — turrets, archers, riders —
    // is a test of a whole biome's build; thrown at a rush build of a few drafts it
    // killed the monster before it reached the boss. Escorts a boss summons itself
    // are part of its fight and still come.
    const plan: RoomPlan = { ...rolled, spawns: rolled.spawns.filter((s) => s.id === stage.boss), reinforcements: [] };
    this.enterArena(plan, stage.depth);
    this.state = 'playing';
    this.roomProgress = ['bossrush', `boss${index + 1}`];
    this.analytics.progression('start', this.roomProgress);
    // Spent before the fight, then straight back into it.
    if (this.monster.pendingLevels > 0) {
      this.draftResumeState = 'playing';
      if (!this.offerCards()) this.draftResumeState = null;
    }
  }

  /**
   * A boss is down and the portal taken: pay for it, then the next — or the end.
   * Takes over from `returnToMap`, which is where a campaign room hands back.
   */
  private advanceBossRush(): void {
    const stage = this.bossRushStage;
    if (stage === null) return;
    this.bossRushDefeated = stage + 1;
    const bonus = BOSS_RUSH_CONFIG.soulsPerBoss;
    this.monster.souls += bonus;
    this.monster.soulsThisRun += bonus;

    if (stage + 1 >= BOSS_RUSH_STAGES.length) {
      this.tracker.outcome = 'victory';
      this.sound.victory();
      this.finishRun();
      return;
    }

    this.monster.heal(this.monster.maxHp * BOSS_RUSH_CONFIG.healBetween, this.world, t('bossRush.breath'));
    this.bankLevels(BOSS_RUSH_CONFIG.levelsPerBoss);
    this.enterBossRushStage(stage + 1);
  }

  // ---- map navigation ------------------------------------------------------

  /** The arena plan for wherever the player currently is, if it is a fight. */
  private get currentPlan(): RoomPlan | null {
    return this.activePlan;
  }

  /**
   * Move to a stop and open whatever it is.
   *
   * Fights load an arena; the market and the altar are pure screens with no world,
   * so the player returns to the map straight afterwards.
   */
  private enterNode(nodeId: number): void {
    const node = this.runMap.nodes[nodeId];
    if (!node) return;

    // Written before anything about the fight exists, so a resume rebuilds it from
    // the same generators: the same arena, not a reroll of it.
    if (isArenaNode(node.kind)) this.suspendRun(nodeId);

    this.currentNodeId = nodeId;
    this.visitedNodes.add(nodeId);
    this.roomIndex = this.difficultyBase + node.depth;

    switch (node.kind) {
      case 'battle':
      case 'elite':
      case 'boss':
        this.loadRoom(nodeId);
        this.state = 'playing';
        this.roomProgress = [this.runMode, biomeTag(this.biome), roomTag(node.depth + this.biomeStartDepth)];
        this.analytics.progression('start', this.roomProgress);
        break;

      case 'market':
        this.openMarket();
        break;

      case 'cursed':
        this.openCursedAltar();
        break;

      case 'event':
        this.openEvent();
        break;
    }
  }

  /**
   * Back to the map after a stop is done — or, after a boss, onward. The first
   * biome's boss opens a gate into the war-camp instead of ending the run; every
   * other boss (the war-camp's, whether reached naturally or started there
   * directly) actually finishes it.
   */
  private returnToMap(): void {
    if (this.bossRushStage !== null) {
      this.advanceBossRush();
      return;
    }
    const node = this.currentNodeId !== null ? this.runMap.nodes[this.currentNodeId] : null;

    // Every third room cleared becomes the checkpoint the next run resumes
    // from if this one doesn't end in victory. Market and altar stops don't
    // move `roomsCleared`, so passing through one between fights can't
    // re-trigger this on a room already checkpointed.
    // Never from a daily: its build holds cards the profile may not own, and the climb
    // it would overwrite belongs to the campaign.
    if (!this.isDailyRun && node && this.tracker.roomsCleared > 0 && this.tracker.roomsCleared % 3 === 0) {
      this.meta.recordCheckpoint(
        this.biome,
        node.depth + this.biomeStartDepth,
        this.snapshotBuild(),
        this.ascension.level,
      );
    }

    if (node && node.kind === 'boss') {
      // A short hunt ends with the land's lord: a whole victory, and the next land
      // opens as a place to start from, same as climbing into it would.
      if (this.shortHunt) {
        if (this.biome < 3) this.meta.recordBiomeReached(this.biome + 1);
        this.tracker.outcome = 'victory';
        this.sound.victory();
        if (!this.isDailyRun) this.meta.clearCheckpoint();
        this.finishRun();
        return;
      }
      if (this.biome === 1) {
        // Permanent the instant the boss falls, independent of how the run
        // subsequently ends — dying partway through the war-camp must not cost
        // the player the unlock they just earned reaching it.
        this.meta.recordBiomeReached(2);
        this.sound.victory();
        this.climbInto(2);
        return;
      }
      if (this.biome === 2) {
        // Same reasoning one act later: the Cathedral opens up regardless of
        // how this run's climb through it goes.
        this.meta.recordBiomeReached(3);
        this.sound.victory();
        this.climbInto(3);
        return;
      }
      this.tracker.outcome = 'victory';
      this.sound.victory();
      // The run is won — the next hunt starts from the top, not from a
      // checkpoint that belonged to the climb that just finished. A daily was never
      // that climb.
      if (!this.isDailyRun) this.meta.clearCheckpoint();
      this.finishRun();
      return;
    }
    this.state = 'map';
  }

  /**
   * Write the run down so a killed process can pick it up again — see
   * `progression/suspend.ts`. `pendingNodeId` names a fight being entered.
   */
  private suspendRun(pendingNodeId: number | null): void {
    // The Horde and the boss rush have no "between" to resume from, and a promo
    // take is not a run.
    if (this.hordeLevel !== null || this.bossRushStage !== null || this.cinema.active || this.monster.hp <= 0) return;
    const run: SuspendedRun = {
      version: 1,
      seed: this.runRng.seed,
      daily: this.isDailyRun,
      dailyKey: dailyKey(),
      ascension: this.ascension.level,
      speciesId: this.monster.species.id,
      biome: this.biome,
      difficultyBase: this.difficultyBase,
      totalRunRooms: this.totalRunRooms,
      biomeStartDepth: this.biomeStartDepth,
      shortHunt: this.shortHunt,
      omens: this.omensOn,
      biomeRngState: this.biomeRngState,
      runRngState: this.runRng.getState(),
      skillRngState: this.skillPool.rngState,
      worldRngState: this.world.rng.getState(),
      visitedNodes: [...this.visitedNodes],
      currentNodeId: this.currentNodeId,
      pendingNodeId,
      room: this.suspendedRoomNumber(pendingNodeId),
      build: this.snapshotBuild(),
      hp: this.monster.hp,
      soulsThisRun: this.monster.soulsThisRun,
      marketMaxHp: [...this.marketMaxHp],
      eventMaxHp: [...this.eventMaxHp],
      eventsSeen: [...this.eventsSeen],
      boonsTaken: this.monster.boonsTaken,
      reviveAdUsed: this.reviveAdUsed,
      tracker: this.tracker.serialize(),
      savedAt: Date.now(),
    };
    saveSuspendedRun(run);
    this.suspended = run;
  }

  /**
   * The room within the biome a snapshot stands before, counted the way the
   * checkpoint line on the menu counts it: the fight being entered, or else the
   * layer after the stop just left.
   */
  private suspendedRoomNumber(pendingNodeId: number | null): number {
    const nodes = this.runMap.nodes;
    const pending = pendingNodeId !== null ? nodes[pendingNodeId] : undefined;
    const here = this.currentNodeId !== null ? nodes[this.currentNodeId] : undefined;
    const depth = pending ? pending.depth : here ? here.depth + 1 : 0;
    return this.biomeStartDepth + depth + 1;
  }

  /** Whether the title screen has a run to offer back, and where it stands. */
  get resumableRun(): { biome: 1 | 2 | 3; room: number } | null {
    const run = this.suspended;
    if (!run) return null;
    // A daily belongs to its day: tomorrow it would be scored against the wrong board.
    if (run.daily && run.dailyKey !== dailyKey()) return null;
    return { biome: run.biome, room: run.room };
  }

  /**
   * Pick a suspended run back up.
   *
   * Replays the run the way it was built: same seed, so the same forks for the card
   * pool and the world; the current biome regenerated from the generator state it was
   * first generated from, so the same map and arenas; then every generator moved to
   * where it stood, the build replayed, and the stops already taken crossed off.
   * Returns false (and forgets the snapshot) if it doesn't fit this build any more.
   */
  private resumeRun(): boolean {
    const run = this.suspended;
    const species = run ? getSpecies(run.speciesId) : undefined;
    if (!run || !species || !this.resumableRun) {
      this.forgetSuspendedRun();
      return false;
    }

    this.resetRunState(run.seed, run.daily, species);
    this.hordeLevel = null;
    if (!run.daily) this.applyAscension(run.ascension);
    else {
      this.dailyDay = run.dailyKey;
      this.applyWeekly(weeklyModifierFor(run.dailyKey));
    }

    this.runRng.setState(run.biomeRngState);
    this.shortHunt = run.shortHunt === true;
    this.omensOn = run.omens === true;
    this.generateBiome(run.biome, run.difficultyBase, run.totalRunRooms, run.biomeStartDepth);
    const ids = run.pendingNodeId === null ? run.visitedNodes : [...run.visitedNodes, run.pendingNodeId];
    if (ids.some((id) => !this.runMap.nodes[id])) {
      // A map without the stops the snapshot names was generated by other code
      // than the one that wrote it.
      this.forgetSuspendedRun();
      return false;
    }
    this.runRng.setState(run.runRngState);
    this.skillPool.rngState = run.skillRngState;
    this.world.rng.setState(run.worldRngState);

    this.applyCheckpointBuild(run.build);
    for (const amount of run.marketMaxHp) {
      this.monster.stats.addModifier({ key: 'maxHp', flat: amount, source: t('offer.maxHp.name') });
    }
    this.marketMaxHp = [...run.marketMaxHp];
    for (const mult of run.eventMaxHp ?? []) {
      this.monster.stats.addModifier({ key: 'maxHp', mult, source: t('event.well.title') });
    }
    this.eventMaxHp = [...(run.eventMaxHp ?? [])];
    for (const id of run.eventsSeen ?? []) this.eventsSeen.add(id);
    this.monster.syncMaxHp(true);
    this.monster.hp = Math.min(this.monster.maxHp, run.hp);
    this.monster.soulsThisRun = run.soulsThisRun;
    this.monster.boonsTaken = run.boonsTaken;
    this.reviveAdUsed = run.reviveAdUsed;

    // After the build: replaying the cards wrote them into the tracker a second time.
    this.tracker.restoreFrom(run.tracker);
    this.tracker.ascension = this.ascension.level;

    for (const id of run.visitedNodes) this.visitedNodes.add(id);
    this.currentNodeId = run.currentNodeId;
    const here = run.currentNodeId !== null ? this.runMap.nodes[run.currentNodeId] : undefined;
    if (here) this.roomIndex = this.difficultyBase + here.depth;

    this.analytics.design(['run', 'resume', this.runMode]);
    this.state = 'map';
    if (run.pendingNodeId !== null) this.enterNode(run.pendingNodeId);
    return true;
  }

  private forgetSuspendedRun(): void {
    clearSuspendedRun();
    this.suspended = null;
    this.state = 'menu';
  }

  /** What `recordCheckpoint` freezes the character as, for `applyCheckpointBuild` to replay. */
  private snapshotBuild(): CheckpointBuild {
    return {
      level: this.monster.level,
      xpIntoLevel: this.monster.xpIntoLevel,
      souls: this.monster.souls,
      skills: this.skillPool.takenList.map((s) => ({ id: s.card.id, stacks: s.stacks })),
      mutationIds: [...this.monster.mutations],
      curseIds: [...this.monster.curses],
    };
  }

  /**
   * Replays a checkpointed build onto the freshly-constructed monster a
   * resumed run starts with. Mutations and curses go through their normal
   * apply paths (a burst of particles/sound on a run's very first frame reads
   * as a fitting "here's what you had" flourish, not a bug); skills are
   * re-acquired stack by stack so `SkillPool`'s own bookkeeping — max-stack
   * limits, what a future draft should avoid repeating — stays correct.
   */
  private applyCheckpointBuild(build: CheckpointBuild): void {
    const monster = this.monster;
    monster.level = build.level;
    monster.xpIntoLevel = build.xpIntoLevel;
    monster.souls = build.souls;

    for (const id of build.mutationIds) {
      const mutation = getMutation(id);
      if (mutation) monster.applyMutation(mutation, this.world);
    }
    for (const id of build.curseIds) {
      const curse = getCurse(id);
      if (!curse) continue;
      applyCurse(curse, monster.stats);
      monster.curses.add(id);
    }
    for (const { id, stacks } of build.skills) {
      const card = getCard(id);
      if (!card) continue;
      for (let i = 0; i < stacks; i++) this.skillPool.acquire(card, monster.stats);
    }

    monster.syncMaxHp(true);
    monster.hp = monster.maxHp;
  }

  private installWorldHooks(): void {
    const world = this.world;

    world.spawnHuman = (id, x, y, tier) => {
      const human = this.makeHuman(id, x, y, tier);
      world.addHuman(human);
      human.alert();
    };

    world.onBuildingBreached = (building, occupants) => {
      this.monster.noteBuildingRazed();

      // Survivors spill out of the wreckage in a panic.
      for (let i = 0; i < occupants; i++) {
        const angle = world.rng.next() * TAU;
        const radius = Math.max(building.rect.w, building.rect.h) * 0.55;
        const human = this.makeHuman(
          'peasant',
          building.x + Math.cos(angle) * radius,
          building.y + Math.sin(angle) * radius,
          this.roomIndex,
        );
        world.addHuman(human);
        human.alert();
        human.witnessDeath(1);
      }
      // Newcomers count toward the room's total so the progress bar stays honest.
      this.humansAtRoomStart += occupants;
      if (this.carnageRoom) {
        this.civiliansAtStart += occupants;
        // A house that burns down after the settlement fell lets out people who run.
        if (this.exitReady) for (const human of world.humans) if (human.archetype.role === 'civilian') human.rout(world);
      }
    };

    world.onHumanKilled = (human, ctx) => {
      if (human === this.nemesisHuman && this.meta.hunter) {
        const rank = this.meta.hunter.rank;
        const bounty = nemesisBounty(rank);
        world.spawnPickup('soul', human.x, human.y, bounty);
        this.meta.hunter = afterNemesisSlain(this.meta.hunter);
        this.nemesisSlainThisRun = true;
        this.nemesisHuman = null;
        this.showBanner(t('nemesis.slain'), t('nemesis.slainSub', { n: bounty }), '#ffcf5a');
        world.camera.shake(12);
        haptic('heavy');
        this.analytics.design(['nemesis', 'slain', `rank${rank}`]);
      }
      if (human.messenger && this.carnageRoom && this.alarmRaised) {
        world.spawnPickup('soul', human.x, human.y, CARNAGE.messengerBounty);
        world.texts.add(human.x, human.y - 40, t('carnage.messengerCaught'), '#ffcf5a', 18, 1);
      }
      this.applyOnKillEffects(human, ctx.sourceLabel);
      if (human.archetype.role === 'boss') this.beginBossKill(human);
    };
  }

  /**
   * The moment a boss dies. Everything here is feel, not rules: the room still
   * clears the ordinary way once the last defender is down.
   *
   * Time slows (see `bossKillTimeScale`), the camera takes the hardest hit it
   * ever takes, the body bursts in its own colours, and whoever is still
   * standing breaks and runs — their leader just died in front of them.
   */
  private beginBossKill(boss: Human): void {
    const world = this.world;
    this.bossKillElapsed = 0;
    haptic('heavy');
    this.bossKillName = boss.archetype.name;
    this.bossKillColor = boss.archetype.accent;

    world.camera.shake(16, 2.2);
    world.camera.freeze(0.14);
    this.sound.bossSlain();

    world.particles.ring(boss.x, boss.y, '#ffffff', 60, 0.35);
    world.particles.ring(boss.x, boss.y, boss.archetype.accent, 160, 0.8);
    world.particles.ring(boss.x, boss.y, boss.archetype.tunic, 260, 1.2);
    world.particles.emit({
      count: 48,
      x: boss.x,
      y: boss.y,
      color: boss.archetype.accent,
      shape: 'blob',
      speed: [120, 520],
      size: [2, 5],
      life: [0.5, 1.2],
      gravity: 160,
    });
    world.particles.emit({
      count: 36,
      x: boss.x,
      y: boss.y,
      color: '#8f1c22',
      shape: 'blob',
      speed: [60, 340],
      size: [2, 4.5],
      life: [0.4, 1],
      gravity: 260,
    });

    for (const human of world.humans) {
      if (!human.alive || human === boss) continue;
      human.statuses.apply({ id: 'fear', duration: 4, sourceLabel: t('bossSlain.verdict') });
      human.witnessDeath(1);
    }
  }

  /**
   * Simulation speed during the boss-kill beat: held at its slowest for a
   * moment, then eased back with a smoothstep so normal speed returns without
   * a visible lurch.
   */
  private bossKillTimeScale(): number {
    const elapsed = this.bossKillElapsed;
    if (elapsed === null || elapsed < BOSS_KILL_HOLD) return elapsed === null ? 1 : BOSS_KILL_MIN_TIME_SCALE;
    const x = clamp((elapsed - BOSS_KILL_HOLD) / BOSS_KILL_EASE, 0, 1);
    const eased = x * x * (3 - 2 * x);
    return BOSS_KILL_MIN_TIME_SCALE + (1 - BOSS_KILL_MIN_TIME_SCALE) * eased;
  }

  private applyOnKillEffects(human: Human, sourceLabel: string): void {
    const stats = this.monster.stats;
    const world = this.world;
    const areaSize = stats.get('areaSize');

    // Contagion: the dead get up. A thrall's own kills land here too, which is what
    // lets it spread through a crowd.
    if (stats.has('raiseThrall') && world.thralls.length < THRALL_TUNING.maxAlive) {
      if (world.rng.next() < THRALL_TUNING.chancePerStack * stats.count('raiseThrall')) {
        world.thralls.push(new Thrall(human.x, human.y, stats.get('damage') * THRALL_TUNING.damageFraction));
        world.particles.emit({
          count: 10,
          x: human.x,
          y: human.y,
          color: '#b6ff7a',
          shape: 'ember',
          speed: [30, 120],
          size: [2, 4],
          life: [0.3, 0.7],
          additive: true,
          gravity: -80,
        });
      }
    }

    if (stats.has('explodeOnKill')) {
      const cfg = ON_KILL_EFFECTS.explodeOnKill;
      const power = stats.get('damage') * (cfg.baseFraction + cfg.perStackFraction * stats.count('explodeOnKill'));
      world.explode(
        human.x,
        human.y,
        cfg.radius * areaSize,
        [{ type: 'physical', amount: power * stats.damageMultiplierFor('physical') }],
        t('skill.flesh-burst.name'),
        { color: '#c0343c', knockback: cfg.knockback },
      );
      // Funeral pyre: the blast leaves the corpse burning.
      if (stats.has('synFuneralPyre')) {
        this.addScorchedGround(human.x, human.y, SYNERGY_TUNING.pyreRadiusMult, 1, t('synergy.funeral-pyre.name'));
      }
    }

    if (stats.has('poisonCloud')) {
      const cfg = ON_KILL_EFFECTS.poisonCloud;
      world.addGroundHazard({
        x: human.x,
        y: human.y,
        radius: cfg.radius * areaSize,
        life: cfg.life,
        dps: stats.get('damage') * cfg.dpsFraction * stats.damageMultiplierFor('poison'),
        type: 'poison',
        color: '#8ed44f',
        sourceLabel: t('effect.plagueCloud'),
        status: {
          id: 'poison',
          duration: cfg.statusDuration,
          stacks: cfg.statusStacks,
          power: stats.get('damage') * cfg.statusPowerFraction,
          sourceLabel: t('effect.plagueCloud'),
        },
      });
      // Smoldering plague: the cloud catches, burning as well as poisoning.
      if (stats.has('synSmolderingPlague')) {
        this.addScorchedGround(
          human.x,
          human.y,
          cfg.radius / MONSTER_BURNING_GROUND.radius,
          SYNERGY_TUNING.plagueFireDpsMult,
          t('synergy.smoldering-plague.name'),
        );
      }
    }

    if (stats.has('fearOnKill')) {
      const cfg = ON_KILL_EFFECTS.fearOnKill;
      const nearby = world.acquireHumanBuffer();
      world.humansInRadiusInto(human.x, human.y, cfg.radius * areaSize, nearby);
      for (const other of nearby) {
        if (other.archetype.role === 'boss') continue;
        other.statuses.apply({ id: 'fear', duration: cfg.duration, sourceLabel: t('skill.dread-roar.name') });
      }
      world.releaseHumanBuffer(nearby);
    }

    if (stats.has('deathBlossom')) {
      const cfg = ON_KILL_EFFECTS.deathBlossom;
      const crit = false;
      const { packets, statuses } = this.monster.buildAttack(crit);
      const scaled = packets.map((p) => ({ type: p.type, amount: p.amount * cfg.damageFraction }));

      for (let i = 0; i < cfg.shards; i++) {
        const angle = (i / cfg.shards) * TAU;
        world.spawnProjectile({
          x: human.x,
          y: human.y,
          angle,
          speed: cfg.speed,
          packets: scaled,
          faction: 'monster',
          sourceLabel: t('skill.death-blossom.name'),
          radius: cfg.projectileRadius,
          range: cfg.range,
          color: this.monster.body.glowColor,
          glow: '#ffffff',
          shape: 'shard',
          statuses,
          owner: this.monster,
          trail: false,
        });
      }
    }

    if (stats.has('devourCorpses')) {
      // Blood harvest: a body that was already bleeding gives up more.
      const bled = stats.has('synBloodHarvest') && human.statuses.has('bleed') ? SYNERGY_TUNING.bloodHarvestMult : 1;
      world.spawnPickup('blood', human.x, human.y, (ON_KILL_EFFECTS.devourCorpses.baseAmount + this.roomIndex) * bled);
    }

    void sourceLabel;
  }

  /**
   * A patch of burning ground the monster owns — the scorched-earth patch a shot
   * leaves, scaled. Synergies that set things alight lay this rather than inventing
   * a fire of their own, so every fire in the game reads and hurts the same.
   */
  private addScorchedGround(x: number, y: number, radiusMult: number, dpsMult: number, sourceLabel: string): void {
    const stats = this.monster.stats;
    const cfg = MONSTER_BURNING_GROUND;
    this.world.addGroundHazard({
      x,
      y,
      radius: cfg.radius * radiusMult * stats.get('areaSize'),
      life: cfg.life,
      dps: stats.get('damage') * cfg.dpsFraction * dpsMult * stats.damageMultiplierFor('fire'),
      type: 'fire',
      color: '#ff7b31',
      sourceLabel,
      status: {
        id: 'burn',
        duration: cfg.burnDuration,
        stacks: 1,
        power: stats.get('damage') * cfg.burnPowerFraction,
        sourceLabel,
      },
    });
  }

  private loadRoom(nodeId: number): void {
    const plan = this.plansByNode.get(nodeId);
    if (!plan) return;
    const index = this.difficultyBase + this.runMap.nodes[nodeId]!.depth;
    // Each fight starts its own sequence. Carried on from the last one, it would stand
    // wherever that fight's every shot and crit had left it, and no two players of the
    // same seed would find the same people hiding in the second village's houses.
    this.world.rng.setState(seedFrom(`${this.runRng.seed}:biome${this.biome}:node${nodeId}`));
    this.enterArena(plan, index);

    // Ranked and shared runs stay as everyone else plays them.
    this.carnageRoom = this.meta.settings.carnage && !this.isDailyRun && !this.cinema.active;
    if (this.carnageRoom) {
      const crowd = this.spawnHumans(planCrowd(plan, index, `${this.runRng.seed}:biome${this.biome}:node${nodeId}`), index, false);
      for (const human of crowd) human.crowd = true;
      this.pickMessengers(crowd, index);
      this.garrisonWarned(plan, index);
      this.humansAtRoomStart = this.world.humans.length;
      this.civiliansAtStart = this.world.humans.filter((h) => h.archetype.role === 'civilian').length;
      this.carnageRoomTime = 0;
      this.alarmRaised = false;
      if (!this.nemesisMetThisRun && !plan.isBoss) {
        const wanted = CARNAGE.nemesisDepths[this.runRng.seed % CARNAGE.nemesisDepths.length]!;
        if (this.runMap.nodes[nodeId]!.depth >= wanted) this.spawnNemesis(plan, index);
      }
      const firstRoom = this.tracker.roomsCleared === 0;
      // A brand-new player's first fight — never a run on a ladder rung, which no
      // first-timer stands on.
      const firstEver = this.meta.lifetime.runs === 0 && this.ascension.level === 0;
      if (firstRoom && (firstEver || this.foretasteForced)) this.beginForetaste();
    }
  }

  /**
   * Carnage, a new player's first room: the monster as it could be — huge, glowing,
   * four times the damage. Taken back the moment the room falls, with one line saying
   * so. The first minute shows what the run is for instead of only promising it.
   */
  private beginForetaste(): void {
    this.foretasteForced = false;
    this.foretasteActive = true;
    const stats = this.monster.stats;
    stats.addModifier({ key: 'damage', mult: CARNAGE.foretasteDamageMult - 1, source: 'foretaste' });
    stats.addModifier({ key: 'maxHp', flat: CARNAGE.foretasteMaxHp, source: 'foretaste' });
    stats.addModifier({ key: 'moveSpeed', mult: CARNAGE.foretasteMoveSpeed, source: 'foretaste' });
    this.monster.syncMaxHp(true);
    this.monster.setForetaste(true);
    this.world.texts.add(this.monster.x, this.monster.y - 90, t('carnage.foretaste'), '#ffcf5a', 20, 1);
  }

  private endForetaste(): void {
    if (!this.foretasteActive) return;
    this.foretasteActive = false;
    this.monster.stats.removeBySource('foretaste');
    this.monster.syncMaxHp(false);
    this.monster.setForetaste(false);
    this.showBanner(t('carnage.foretasteGoneTitle'), t('carnage.foretasteGone'), '#c9b6ff');
    this.world.particles.ring(this.monster.x, this.monster.y, '#c9b6ff', 140, 0.9);
    this.world.camera.shake(6);
    haptic('heavy');
  }

  /** Two moments can land in one step (a room falls and the foretaste ends): they queue. */
  private readonly bannerQueue: Array<{ title: string; sub: string; color: string }> = [];

  private showBanner(title: string, sub: string, color: string): void {
    if (this.banner.timer > 0) {
      this.bannerQueue.push({ title, sub, color });
      return;
    }
    this.banner = { title, sub, color, timer: BANNER_SECONDS };
  }

  /**
   * Carnage: the hunter steps into this room — a knight with a name over his head,
   * scaled by rank, who already knows where the monster is.
   */
  private spawnNemesis(plan: RoomPlan, index: number): void {
    this.nemesisMetThisRun = true;
    const hunter = (this.meta.hunter ??= newNemesis(this.runRng.seed));
    // As far from the entrance as the garrison stands: he walks the length of the
    // settlement to you, which gives the banner time to be read.
    let spot = { x: plan.bounds.x + plan.bounds.w / 2, y: plan.bounds.y + plan.bounds.h / 2 };
    let best = -1;
    for (const s of plan.spawns) {
      const d = Math.hypot(s.x - plan.monsterStart.x, s.y - plan.monsterStart.y);
      if (d > best) {
        best = d;
        spot = { x: s.x, y: s.y };
      }
    }
    const human = this.makeHuman('knight', spot.x, spot.y, index + hunter.rank * 2);
    human.maxHp *= nemesisHpScale(hunter.rank);
    human.hp = human.maxHp;
    human.title = `${nemesisName(hunter)} · ${t('nemesis.rank', { n: hunter.rank })}`;
    this.world.addHuman(human);
    human.alert();
    this.nemesisHuman = human;
    this.humansAtRoomStart = this.world.humans.length;
    this.showBanner(
      t('nemesis.arrives'),
      hunter.victories > 0 ? `${nemesisName(hunter)} · ${t('nemesis.remembers', { n: hunter.victories })}` : nemesisName(hunter),
      '#ffcf5a',
    );
    this.sound.bossSpawn(this.monster);
    this.analytics.design(['nemesis', 'met', `rank${hunter.rank}`]);
  }

  /** Dev: the next campaign room opens with the foretaste, even on an old profile. */
  debugForetaste(): void {
    this.foretasteForced = true;
  }

  /** Carnage: who will run for help once the alarm goes up. Far from the entrance first. */
  private pickMessengers(crowd: readonly Human[], index: number): void {
    const start = this.monster;
    const ranked = [...crowd].sort(
      (a, b) => Math.hypot(b.x - start.x, b.y - start.y) - Math.hypot(a.x - start.x, a.y - start.y),
    );
    // From the far half, at random, so it is not always the same corner.
    const pool = ranked.slice(0, Math.max(1, Math.ceil(ranked.length / 2)));
    const count = Math.min(pool.length, messengersFor(index));
    for (const human of this.world.rng.sample(pool, count)) human.messenger = true;
  }

  /**
   * Carnage: messengers who escaped the last settlement warned this one. It fields
   * extra defenders, drawn from its own garrison's kinds so they fit its depth.
   */
  private garrisonWarned(plan: RoomPlan, index: number): void {
    if (this.warnings <= 0) return;
    const kinds = plan.spawns.filter((s) => {
      const role = HUMAN_ARCHETYPES[s.id].role;
      return role !== 'civilian' && role !== 'boss' && s.mountedBuildingIndex === undefined;
    });
    if (kinds.length === 0) {
      this.warnings = 0;
      return;
    }
    const extra: PlannedSpawn[] = [];
    const count = this.warnings * CARNAGE.warnedDefenders;
    for (let i = 0; i < count; i++) {
      const base = this.world.rng.pick(kinds);
      extra.push({ id: base.id, x: base.x + this.world.rng.range(-40, 40), y: base.y + this.world.rng.range(-40, 40) });
    }
    this.spawnHumans(extra, index, false);
    this.world.texts.add(this.monster.x, this.monster.y - 70, t('carnage.warned', { n: count }), '#ff6b6b', 18, 1);
    this.warnings = 0;
  }

  /**
   * Carnage, every step: the alarm goes up at the first kill (or soon anyway), the
   * messengers set off, and any who made it to the edge are counted.
   */
  private updateMessengers(dt: number): void {
    const world = this.world;
    this.carnageRoomTime += dt;
    if (!this.alarmRaised && !this.exitReady) {
      const killed = this.tracker.totalKills > this.roomKillsAtStart;
      if (killed || this.carnageRoomTime > CARNAGE.alarmFallbackSeconds) {
        this.alarmRaised = true;
        const plan = this.currentPlan;
        for (const human of world.humans) {
          if (!human.alive || !human.messenger || human.routed || !plan) continue;
          human.sendAsMessenger(escapeTarget(human, plan.bounds, plan.wallThickness));
          world.texts.add(human.x, human.y - 34, t('carnage.messenger'), '#ff3b3b', 16, 1);
        }
        this.sound.bossSpawn(this.monster);
      }
    }
    for (const human of world.humans) {
      if (!human.escaped) continue;
      human.escaped = false;
      this.warnings++;
      world.texts.add(this.monster.x, this.monster.y - 60, t('carnage.messengerEscaped'), '#ff6b6b', 16, 1);
      haptic('hurt');
    }
  }

  /**
   * Turns a `RoomPlan` into a live arena: world reset, buildings instanced,
   * garrison spawned, monster placed. Shared by the campaign's `loadRoom` (which
   * looks its plan up from `plansByNode`) and Horde's `beginHordeRun` (which
   * generates one on the spot) — everything past "I have a plan and an index" is
   * identical between the two.
   */
  private enterArena(plan: RoomPlan, index: number): void {
    this.roomIndex = index;
    this.activePlan = plan;
    this.carnageRoom = false;
    // A boss-kill beat still playing from the last room must not slow the next one.
    this.bossKillElapsed = null;

    this.world.reset(plan.bounds, plan.wallThickness);
    this.renderer.terrain.build(plan);

    for (const planned of plan.buildings) {
      this.world.buildings.push(
        new Building(planned.kind, planned.rect, this.world.rng, 1 + index * BUILDING_HP_SCALE_PER_ROOM_INDEX),
      );
    }
    this.world.markSolidsDirty();

    this.spawnHumans(plan.spawns, index, false);

    for (const relic of plan.relics) {
      this.world.spawnBoon(relic.x, relic.y);
    }

    this.monster.x = plan.monsterStart.x;
    this.monster.y = plan.monsterStart.y;
    this.monster.vx = 0;
    this.monster.vy = 0;
    this.monster.resetMotion();
    this.monster.statuses.clear();
    this.monster.onRoomStart(this.world);
    this.lastHp = this.monster.hp;

    this.camera.snapTo(this.monster.x, this.monster.y);
    this.humansAtRoomStart = this.world.humans.length;
    this.exitReady = false;
    this.reinforcementsSpawned = false;
    this.stallTimer = 0;
    this.stallDamageMark = this.tracker.totalDamageDealt;
    this.stallKillMark = this.tracker.totalKills;
    this.roomIntroTimer = ROOM_INTRO_DURATION;
    this.banner.timer = 0;
    this.bannerQueue.length = 0;
    // The land's omen is named over its first fight, once the room's title has gone.
    if (this.omenAnnounce && this.omen) {
      this.omenAnnounce = false;
      this.showBanner(t('omen.banner', { name: t(`omen.${this.omen.id}.name`) }), this.omenFactsLine(this.omen), this.omen.color);
    }
    this.roomKillsAtStart = this.tracker.totalKills;

    this.tracker.beginRoom(index, plan.name);
    if (plan.isBoss) this.sound.bossSpawn(this.monster);
  }

  /**
   * Build `Human`s from a planned spawn list and drop them into the world.
   *
   * Shared by the room's initial garrison and a reinforcement wave arriving
   * mid-fight — `alertNow` is the only real difference: the initial wave still
   * relies on each unit's own `alertDelay`/proximity to notice the monster, while
   * reinforcements already know exactly where the fight is the moment they arrive
   * (same convention `world.spawnHuman` uses for a building-breach spawn).
   */
  private spawnHumans(spawns: readonly PlannedSpawn[], tier: number, alertNow: boolean): Human[] {
    const spawned: Human[] = [];
    for (const spawn of spawns) {
      const human = this.makeHuman(spawn.id, spawn.x, spawn.y, tier);
      // Turrets built with `mountedBuildingIndex` (roomgen.ts) are shielded by that
      // tower until it falls — `world.buildings` is filled in the same order as
      // `plan.buildings`, so the index still lines up here.
      if (spawn.mountedBuildingIndex !== undefined) {
        human.mountedOn = this.world.buildings[spawn.mountedBuildingIndex] ?? null;
      }
      this.world.addHuman(human);
      if (alertNow) human.alert();
      spawned.push(human);
    }
    return spawned;
  }

  private completeRoom(): void {
    this.tracker.endRoom(this.monster.healthFraction);
    // One more ember on the ash map. Campaign and daily lands only: the Horde's arena
    // and the boss rush are not places on it.
    if (this.hordeLevel === null && this.bossRushStage === null && !this.cinema.active) {
      this.meta.burnSettlement(this.biome);
    }
    if (this.roomProgress) {
      // Score is the health left, in percent: a room everyone clears on 5% is a wall,
      // one they clear on 95% is filler — the pass rate alone can't tell those apart.
      this.analytics.progression('complete', this.roomProgress, Math.round(this.monster.healthFraction * 100));
      this.roomProgress = null;
    }

    // Skill cards come from levelling, which the player spends whenever they like.
    // Depth only gates evolution, which is a bigger, rarer decision.
    const evolve =
      this.bossRushStage !== null
        ? BOSS_RUSH_CONFIG.mutationAfter.includes(this.bossRushStage)
        : isEvolutionRoom(this.roomIndex);
    if (evolve) {
      this.pendingMutations = drawMutations(
        this.runRng,
        this.monster.mutations,
        this.monster.stats,
        3,
        this.contentGate,
      );
      if (this.pendingMutations.length > 0) {
        this.state = 'mutation';
        return;
      }
    }

    this.returnToMap();
  }

  // ---- market --------------------------------------------------------------

  /**
   * Stock the den.
   *
   * Prices climb with depth so souls keep their value late, and the cure only
   * appears when there is something to cure — an offer you can never use is just
   * noise on the screen.
   */
  private openMarket(): void {
    const depth = this.roomIndex;
    const price = (base: number): number => Math.round(base * this.ascension.marketPrice);
    const offers: MarketOffer[] = [
      { kind: 'card', price: price(28 + depth * 7), amount: 0, sold: false },
      { kind: 'heal', price: price(18 + depth * 5), amount: 40, sold: false },
      { kind: 'maxHp', price: price(24 + depth * 6), amount: 25, sold: false },
    ];

    if (this.monster.curses.size > 0) {
      offers.push({ kind: 'cure', price: price(40 + depth * 9), amount: 0, sold: false });
    }

    this.marketOffers = offers;
    this.state = 'market';
  }

  private buyOffer(index: number): void {
    const offer = this.marketOffers[index];
    if (!offer || offer.sold || this.monster.souls < offer.price) return;

    this.monster.souls -= offer.price;
    offer.sold = true;
    this.analytics.design(['market', 'buy', offer.kind], offer.price);
    this.sound.cardPick();

    switch (offer.kind) {
      case 'card':
        // Nested draft: remember to come back here rather than to the arena.
        this.cardsReturnState = 'market';
        this.cardAdRerollUsed = false;
        if (!this.openCardDraft()) this.cardsReturnState = null;
        break;

      case 'heal':
        this.monster.heal(
          this.monster.maxHp * (offer.amount / 100),
          this.world,
          t('offer.heal.name'),
        );
        break;

      case 'maxHp':
        this.monster.stats.addModifier({
          key: 'maxHp',
          flat: offer.amount,
          source: t('offer.maxHp.name'),
        });
        this.monster.syncMaxHp(true);
        this.marketMaxHp.push(offer.amount);
        break;

      case 'cure': {
        // Lift the first curse taken; they are all equally permanent otherwise.
        const id = [...this.monster.curses][0];
        if (id) {
          const curse = getCurse(id);
          if (curse) this.monster.stats.removeBySource(curseName(curse));
          this.monster.curses.delete(id);
          this.monster.syncMaxHp(false);
        }
        break;
      }
    }
  }

  // ---- cursed altar --------------------------------------------------------

  /**
   * Offer two bargains.
   *
   * The cards are drawn from the high end of the pool — a curse is only a real
   * decision if what it buys could change the run.
   */
  private openCursedAltar(): void {
    const cards = this.skillPool.draw(
      2,
      { taken: new Map(), stats: this.monster.stats, depth: this.roomIndex + 6 },
      1.2,
      'rare',
    );
    const curses = rollCurses(this.runRng, this.monster.curses, cards.length);

    this.cursedOffers = cards.map((card, i) => ({ card, curse: curses[i]! }));
    // Nothing left to offer: don't strand the player on an empty altar.
    if (this.cursedOffers.length === 0) {
      this.returnToMap();
      return;
    }
    this.state = 'cursed';
  }

  /** An event stop: one scene this run has not shown yet. */
  private openEvent(): void {
    const event = pickEvent(this.runRng, this.eventsSeen);
    this.eventsSeen.add(event.id);
    this.eventView = { event, outcomeKey: null, souls: this.monster.souls };
    this.eventDrafts = 0;
    this.state = 'event';
    this.analytics.design(['event', 'open', event.id]);
  }

  private chooseEvent(index: number): void {
    const view = this.eventView;
    if (!view || view.outcomeKey !== null) return;
    const choice = view.event.choices[index];
    if (!choice) return;
    const cost = choice.costSouls ?? 0;
    if (this.monster.souls < cost) return;
    this.monster.souls -= cost;

    const outcomeIndex = resolveChoice(choice, this.runRng);
    const outcome = choice.outcomes[outcomeIndex]!;
    const depth = this.roomIndex;
    const source = t(`event.${view.event.id}.title`);
    for (const effect of outcome.effects) {
      switch (effect.kind) {
        case 'heal':
          this.monster.hp = Math.min(this.monster.maxHp, this.monster.hp + this.monster.maxHp * effect.fraction);
          break;
        case 'hurt':
          this.monster.hp = Math.max(1, this.monster.hp - this.monster.maxHp * effect.fraction);
          break;
        case 'souls':
          this.monster.souls += soulsFor(effect, depth);
          break;
        case 'draft':
          this.eventDrafts += effect.count;
          break;
        case 'curse': {
          const curse = rollCurses(this.runRng, this.monster.curses, 1)[0];
          if (curse) {
            applyCurse(curse, this.monster.stats);
            this.monster.curses.add(curse.id);
            this.tracker.recordCurse(curse.id, curseName(curse));
            this.monster.syncMaxHp(false);
          }
          break;
        }
        case 'maxHp':
          this.monster.stats.addModifier({ key: 'maxHp', mult: effect.mult, source });
          this.eventMaxHp.push(effect.mult);
          this.monster.syncMaxHp(false);
          break;
        case 'hunter':
          if (this.meta.settings.carnage) {
            this.meta.hunter = this.meta.hunter
              ? { ...this.meta.hunter, rank: Math.min(CARNAGE.nemesisMaxRank, this.meta.hunter.rank + 1) }
              : newNemesis(this.runRng.seed, 2);
          }
          break;
      }
    }
    // An outcome with a coin toss names which side it fell on; a sure one has one text.
    const suffix = choice.outcomes.length > 1 ? `.${outcomeIndex}` : '';
    view.outcomeKey = `event.${view.event.id}.${choice.id}.result${suffix}`;
    this.sound.mutation();
    this.analytics.design(['event', 'choose', view.event.id, choice.id]);
  }

  private leaveEvent(): void {
    this.eventView = null;
    const drafts = this.eventDrafts;
    this.eventDrafts = 0;
    this.returnToMap();
    if (drafts > 0) {
      this.monster.pendingLevels += drafts;
      this.giftDrafts = drafts;
      this.giftKind = 'event';
      this.draftResumeState = this.state;
      if (!this.offerCards()) this.draftResumeState = null;
    }
  }

  private takeCursedOffer(index: number): void {
    const offer = this.cursedOffers[index];
    if (!offer) return;

    this.skillPool.acquire(offer.card, this.monster.stats);
    this.tracker.recordSkill(offer.card.id, offer.card.name, offer.card.rarity);
    this.analytics.design(['card', 'pick', 'cursed', offer.card.id]);
    this.analytics.design(['curse', 'take', offer.curse.id]);

    applyCurse(offer.curse, this.monster.stats);
    this.monster.curses.add(offer.curse.id);
    this.tracker.recordCurse(offer.curse.id, curseName(offer.curse));
    // Curses that cut max HP must not kill: keep the health ratio.
    this.monster.syncMaxHp(false);

    this.sound.mutation();
    this.cursedOffers = [];
    this.returnToMap();
  }

  /**
   * Show three cards. Used both by levelling and by the market, which sells a draft.
   * Returns false when the pool has nothing left to offer.
   */
  private openCardDraft(): boolean {
    this.pendingCards = this.skillPool.draw(3, {
      taken: new Map(),
      stats: this.monster.stats,
      depth: this.roomIndex,
    });

    if (this.pendingCards.length === 0) return false;
    this.state = 'cards';
    return true;
  }

  /** Open the draft against one banked level. Returns false if none is due. */
  private offerCards(): boolean {
    if (this.monster.pendingLevels <= 0) return false;

    if (!this.openCardDraft()) {
      // Pool exhausted: don't strand the player holding an unspendable level.
      this.monster.pendingLevels = 0;
      return false;
    }
    return true;
  }

  private finishRun(): void {
    this.ads.notifyGameplayStop();
    const tr = this.tracker;
    this.runEpithetId = runEpithet({
      kills: tr.totalKills,
      buildings: tr.buildingsDestroyed,
      roomsCleared: tr.roomsCleared,
      timesHit: tr.timesHit,
      bestKillStreak: tr.bestKillStreak,
      outcome: tr.outcome,
      damageByType: tr.damageDealtByType,
      totalDamage: tr.totalDamageDealt,
      thrallKills: tr.damageBySource.get(t('effect.thrall'))?.kills ?? 0,
      possessedKills: tr.damageBySource.get(t('effect.possessed'))?.kills ?? 0,
      nemesisSlain: this.nemesisSlainThisRun,
    });
    this.analytics.design(['epithet', this.runEpithetId]);
    this.runsSinceInterstitial++;
    // The hunter was still standing when the monster fell: he comes back for it.
    if (this.nemesisHuman?.alive && !this.monster.alive && this.meta.hunter) {
      this.meta.hunter = afterNemesisWon(this.meta.hunter);
      this.analytics.design(['nemesis', 'won', `rank${this.meta.hunter.rank}`]);
    }
    this.nemesisHuman = null;
    // Scored, so nothing is left to resume. A Horde run or a boss rush never wrote a
    // snapshot, and must not wipe the campaign run that may be waiting behind it.
    if (this.hordeLevel === null && this.bossRushStage === null) {
      clearSuspendedRun();
      this.suspended = null;
    }
    // The ladder's reward is paid on what the run banks, so a rung's leaner
    // harvest still bites inside the run, where souls are also experience.
    const earned = Math.floor(this.monster.soulsThisRun * this.ascension.soulReward);
    this.soulsAtRunStart = earned;
    // Permanent the instant the run is scored, regardless of which of the several
    // places a Horde run can end landed it here — death, a declined revive, or
    // reaching the target duration (the only place `outcome` is actually set to
    // 'victory' for Horde; see `checkHordeProgress`).
    const horde = this.hordeLevel !== null ? { level: this.hordeLevel, wave: this.hordeWaveNumber } : undefined;
    this.hordeNewRecord = horde
      ? this.meta.recordHordeResult(horde.level, {
          survived: this.tracker.outcome === 'victory',
          seconds: Math.min(this.hordeElapsed, this.hordeTargetSeconds),
          wave: horde.wave,
          kills: this.tracker.totalKills,
        })
      : false;
    const bossRush =
      this.bossRushStage !== null ? { defeated: this.bossRushDefeated, total: BOSS_RUSH_STAGES.length } : undefined;
    this.bossRushNewRecord = bossRush
      ? this.meta.recordBossRushResult(bossRush.defeated, Math.round(this.tracker.elapsed))
      : false;
    // Any campaign victory climbs the ladder, a daily's included — the first one
    // is what opens it.
    this.ascensionOpened =
      !horde && !bossRush && this.tracker.outcome === 'victory'
        ? this.meta.recordAscensionVictory(this.ascension.level)
        : null;
    this.earnedTrials = this.meta.recordRun(this.tracker, earned, { daily: this.isDailyRun, horde, bossRush });
    this.reportRunEnd(earned);
    // The second helping is offered for what the run actually banked, and only where
    // an ad can be delivered: a button that can't keep its promise is not offered.
    // Nor is one that promises next to nothing (`DOUBLE_SOULS_MIN_EARNED`).
    this.doubleSouls =
      earned >= DOUBLE_SOULS_MIN_EARNED && !this.cinema.active && this.ads.isRewardedAdAvailable()
        ? 'offer'
        : 'none';
    if (this.doubleSouls === 'offer') this.analytics.design(['ad', 'double_souls', 'offered']);
    // A daily or an endless stand may go on the board — the player's choice, one
    // tap on the results.
    this.boardSubmitted = null;
    this.boardMode = this.hordeEndless ? 'horde' : 'daily';
    const boardable = this.isDailyRun || (this.hordeEndless && this.hordeElapsed >= 5);
    this.boardSubmit = {
      phase: boardable && !this.cinema.active && leaderboardAvailable() ? 'offer' : 'none',
      rank: null,
      total: 0,
    };
    this.resultsView.scroll = 0;
    this.resultsView.expanded = false;
    this.state = 'results';
  }

  /**
   * Everything a finished run tells analytics. One place, because a run can end from
   * half a dozen call sites (death, declined revive, retreat from pause or the map,
   * Horde's clock) and every one of them funnels through `finishRun`.
   */
  private reportRunEnd(soulsEarned: number): void {
    const a = this.analytics;
    const outcome = this.quitting ? 'quit' : this.tracker.outcome === 'victory' ? 'victory' : 'death';
    const status = outcome === 'victory' ? 'complete' : 'fail';

    if (this.roomProgress) {
      a.progression('fail', this.roomProgress);
      this.roomProgress = null;
    }
    // Score: rooms cleared for the campaign, seconds survived for Horde — the one
    // number that says how far this attempt got.
    const score =
      this.hordeLevel !== null
        ? Math.floor(this.hordeElapsed)
        : this.bossRushStage !== null
          ? this.bossRushDefeated
          : this.tracker.roomsCleared;
    a.progression(status, this.runProgress, score);
    a.design(['run', 'end', this.runMode, outcome], Math.round(this.tracker.elapsed));
    if (outcome === 'death') a.design(['run', 'killer', this.runMode, this.tracker.killerId || 'unknown']);
    if (this.hordeLevel !== null) a.design(['horde', 'wave', this.runProgress[1]!], this.hordeWaveNumber);
    if (this.bossRushStage !== null) a.design(['bossrush', 'defeated'], this.bossRushDefeated);
    a.resource('source', 'souls', soulsEarned, 'run', this.runMode);
    for (const trial of this.earnedTrials) a.design(['trial', trial.id]);
    // Real players' hardware, which is the thing the two dev machines can't show.
    a.design(['perf', 'frame_ms', this.touchActive() ? 'touch' : 'desktop'], Math.round(this.frameCostMs * 10) / 10);
  }

  /**
   * Called once the ad promise settles — anywhere from a second to however long a
   * real network's video runs.
   *
   * Guarded on the state still being 'revive': the frame-error fallback in
   * `recoverFromFrameError` can have bounced the player back to the menu, or they may
   * already be mid-way into a new run, by the time this fires. Reviving a monster
   * that no longer belongs to the run in progress would be a bug no player action
   * caused.
   */
  private resolveRevive(result: AdResult): void {
    if (this.state !== 'revive') return;

    this.reportAdResult(result, 'revive');
    if (result === 'completed') {
      this.reviveAdUsed = true;
      this.monster.revive(this.world, 0.5, t('effect.adRevive'), () => this.sound.secondWind());
      this.state = this.hordeLevel !== null ? 'hordePlaying' : 'playing';
    } else {
      this.finishRun();
    }
  }

  // ---- frame ---------------------------------------------------------------

  /**
   * One frame.
   *
   * The body is wrapped because the call that schedules the *next* frame is the last
   * thing here: an exception escaping `update()` or `draw()` used to mean no frame was
   * ever scheduled again, and the game hung permanently on a single bad number. It has
   * happened for real — `roundRect` with a negative radius on a narrow viewport. A
   * dropped frame is a glitch; a dropped `requestAnimationFrame` is the end of the
   * session, so the two must not share a fate.
   */
  private frame = (nowMs: number, forced = false): void => {
    // Frame cap: a frame arriving before its slot is skipped outright — no update,
    // no draw — and the next one simply sees a longer delta. The simulation steps
    // at a fixed rate from real time, so a capped game plays identically, it just
    // draws less. 30 is the player's choice for a phone that runs hot; 60 always
    // applies in the phone shells, to keep a 120 Hz screen from draining the battery.
    // The browser on a high-refresh desktop monitor is left alone. Which refreshes a
    // cap can actually land on depends on the display — that is `FramePacer`'s job.
    const cap = this.meta.settings.frameCap === 30 ? 30 : Capacitor.isNativePlatform() ? 60 : 0;
    if (!forced && !this.pacer.shouldDraw(nowMs, this.cinema.active ? 0 : cap)) {
      requestAnimationFrame(this.frame);
      return;
    }
    const rawDelta = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    // Clamp so an alt-tab doesn't fast-forward the simulation — and never below
    // zero: a timestamp from behind the last one (a hand-stepped frame ran ahead of
    // the real clock) would otherwise drive the step accumulator negative and freeze
    // the fight for as long as it took to climb back.
    const delta = clamp(rawDelta, 0, 0.25) * this.cinema.timeScale;

    const started = performance.now();

    try {
      this.applySettings();
      this.renderer.syncCamera(this.camera);
      // Only the arena turns a touch into a stick and buttons; every other screen
      // needs a touch to keep behaving like a click, or none of the existing menus
      // would work on glass at all.
      this.input.setTouchContext(
        this.meta.settings.touchControls !== 'off',
        this.state === 'playing' || this.state === 'hordePlaying' ? 'play' : 'ui',
      );

      // One reading of the notch per frame, handed to both the half that hit-tests
      // touches and the half that draws what they hit. Splitting that would be the
      // same bug as a touch button drawn somewhere other than where it is tested.
      const safe = this.renderer.safe;
      this.input.setSafeArea(safe, this.renderer.viewScale);
      this.ui.frame(this.input, this.renderer.safeWidth, this.renderer.safeHeight, {
        x: -safe.left,
        y: -safe.top,
        w: this.renderer.width,
        h: this.renderer.height,
      });

      this.update(delta);
      this.draw(delta);
      this.consecutiveFrameErrors = 0;

      // Exponential smoothing: a raw per-frame number flickers too fast to read, and
      // the point of showing it is to notice a trend, not to catch one bad frame.
      const cost = performance.now() - started;
      this.lastFrameCostMs = cost;
      this.frameCostMs = this.frameCostMs === 0 ? cost : this.frameCostMs * 0.9 + cost * 0.1;
    } catch (error) {
      this.recoverFromFrameError(error);
    } finally {
      // Both in `finally`: input must not stay latched on a frame that threw, and the
      // next frame has to be scheduled even if recovery itself goes wrong.
      this.input.endFrame();
      requestAnimationFrame(this.frame);
    }
  };

  /**
   * Put the canvas back in a usable state after a frame threw.
   *
   * Unwinding the context stack is the part that matters. `begin()` resets the
   * transform every frame, but a `clip()` left behind by a throw between `save()` and
   * `restore()` survives it, and every later frame would draw into that clip — the
   * screen goes mostly blank with no error to explain it. Restoring past the bottom of
   * the stack is defined as a no-op, so unwinding blind is safe.
   */
  private recoverFromFrameError(error: unknown): void {
    const ctx = this.renderer.ctx;
    for (let i = 0; i < 32; i++) ctx.restore();

    this.consecutiveFrameErrors++;
    this.frameErrors++;

    const message = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error);
    // Log the first of each distinct failure. A fault that repeats every frame would
    // otherwise bury the console — and itself — under thousands of identical lines.
    if (message !== this.lastFrameError) {
      this.lastFrameError = message;
      console.error(`[samarkand] frame failed (${this.frameErrors} total):`, error);
      this.analytics.error(message);
    }

    // Still failing a second later: whatever is broken is broken every frame, and the
    // player is looking at a frozen picture. The menu draws almost none of the code
    // that a run does, so backing out to it is the best chance of staying playable.
    if (this.consecutiveFrameErrors === BROKEN_FRAME_LIMIT && this.state !== 'menu') {
      console.error('[samarkand] too many failed frames in a row — returning to the menu');
      this.state = 'menu';
    }
  }

  private update(delta: number): void {
    if (this.state === 'map') {
      if (!this.suspendWrittenOnMap) {
        this.suspendWrittenOnMap = true;
        this.suspendRun(null);
      }
    } else if (this.state !== 'pause' && this.state !== 'settings') {
      this.suspendWrittenOnMap = false;
    }
    // A press left over from before a card pick or a pause would otherwise fire on the
    // first step back, long after the player meant it.
    if (this.state !== 'playing' && this.state !== 'hordePlaying') this.actions.clear();

    switch (this.state) {
      case 'menu':
      case 'lifetime':
      case 'lair':
      case 'trials':
      case 'board':
      case 'settings':
      case 'hordeMenu':
      case 'ascension':
      case 'bestiary':
        this.menuTime += delta;
        return;

      case 'playing':
      case 'hordePlaying':
        this.updatePlaying(delta);
        return;

      case 'map':
      case 'market':
      case 'cursed':
      case 'event':
        if (this.input.consumePress('pause')) {
          this.pauseReturnState = this.state;
          this.state = 'pause';
          return;
        }
        // Between-stop screens have no world behind them; only their own clock runs.
        this.mapTime += delta;
        this.ambience.update(0.05, 0);
        return;

      case 'cards':
      case 'trophy':
      case 'mutation':
      case 'pause':
      case 'results':
        // Modal states still animate the camera so the frozen world doesn't jitter.
        this.camera.update(delta);
        return;

      case 'revive':
        this.camera.update(delta);
        this.reviveElapsed += delta;
        return;
    }
  }

  /** Shared by `'playing'` and `'hordePlaying'` — both just step the simulation. */
  private updatePlaying(delta: number): void {
    if (this.input.wasPressed('stats')) this.showBuildSheet = !this.showBuildSheet;
    // Claimed, or the pause screen drawn later this same frame would read the very
    // same press and resume immediately.
    if (this.input.consumePress('pause')) {
      this.pauseReturnState = this.state;
      this.state = 'pause';
      return;
    }

    for (const action of SIMULATION_ACTIONS) {
      if (this.input.wasPressed(action)) this.actions.press(action);
    }

    // Captured up front: `step()` can change `this.state` itself (death, a level
    // banked mid-fight), and the loop must stop the instant it does either way.
    const activeState = this.state;
    this.accumulator += delta * this.bossKillTimeScale();
    if (this.bossKillElapsed !== null) {
      this.bossKillElapsed += delta;
      if (this.bossKillElapsed >= BOSS_KILL_DURATION) this.bossKillElapsed = null;
    }
    let steps = 0;

    while (this.accumulator >= FIXED_STEP && steps < MAX_STEPS_PER_FRAME) {
      this.accumulator -= FIXED_STEP;
      steps++;
      this.step(FIXED_STEP);
      if (this.state !== activeState) break;
    }

    // If we fell too far behind, drop the backlog rather than spiral.
    if (this.accumulator > FIXED_STEP * MAX_STEPS_PER_FRAME) this.accumulator = 0;

    this.camera.update(delta);
    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - delta * 2.2);
    if (this.roomIntroTimer > 0) this.roomIntroTimer -= delta;
    // A banner waits out the room's own title card rather than printing over it.
    if (this.banner.timer > 0 && this.roomIntroTimer <= 0) {
      this.banner.timer -= delta;
      const next = this.banner.timer <= 0 ? this.bannerQueue.shift() : undefined;
      if (next) this.banner = { ...next, timer: BANNER_SECONDS };
    }
    this.updateAudio(delta);
  }

  /**
   * Keep the mix following the fight.
   *
   * Tension rises with how much of the settlement is still standing against you and
   * with recent damage taken; danger is purely how close to death you are, and it
   * drives the heartbeat layer.
   */
  private updateAudio(delta: number): void {
    this.audio.setListener(this.camera.x, this.camera.y);

    this.heat = Math.max(0, this.heat - delta * 0.5);

    const alive = this.world.livingHumans;
    const crowd = Math.min(1, alive / 8);
    const tension = this.exitReady ? 0.05 : Math.min(1, crowd * 0.8 + this.heat * 0.4);
    const danger = this.monster.alive ? Math.max(0, 1 - this.monster.healthFraction / 0.35) : 0;
    const boss = !this.exitReady && this.bossAlive;

    this.ambience.update(tension, danger, boss);
  }

  /** How far the picture is behind the last step. Holds still along with a paused fight. */
  private get stepRemainder(): number {
    return stepRemainder(this.accumulator, FIXED_STEP);
  }

  /** One fixed simulation tick. */
  private step(dt: number): void {
    const world = this.world;

    // Before hit-stop, so that a frozen step has nothing left to draw its way across.
    world.beginStep();
    this.camera.beginStep();

    // Hit-stop freezes the simulation for a few frames on heavy hits.
    const simDt = this.camera.consumeHitStop(dt);
    world.stepSeconds = simDt;
    if (simDt <= 0) return;

    if (this.cinema.immortal && this.monster.alive) this.monster.hp = this.monster.maxHp;

    world.time += simDt;
    this.tracker.tick(simDt);
    world.rebuildGrid();

    this.monster.handleInput(this.input, this.actions, world, simDt);
    // Real seconds, so a boss kill's slow motion doesn't stretch the buffer — but only
    // for steps that ran: hit-stop holds the cooldown a press is waiting on, and must
    // hold the press with it.
    this.actions.age(simDt / this.bossKillTimeScale());
    this.monster.update(simDt, world);

    for (const human of world.humans) {
      if (human.alive) human.update(simDt, world);
    }
    for (const thrall of world.thralls) {
      if (thrall.alive) thrall.update(simDt, world);
    }
    if (this.carnageRoom && simDt > 0) {
      this.trample();
      this.updateMessengers(simDt);
    }
    for (const projectile of world.projectiles) {
      if (projectile.alive) projectile.update(simDt, world);
    }
    for (const building of world.buildings) {
      building.update(simDt, world);
    }
    for (const pickup of world.pickups) {
      if (pickup.alive) pickup.update(simDt, world);
    }

    world.updateEffects(simDt);
    world.cull();

    this.camera.follow(this.monster, this.monster.vx, this.monster.vy, simDt);

    // Damage feedback.
    if (this.monster.hp < this.lastHp) {
      const share = (this.lastHp - this.monster.hp) / this.monster.maxHp;
      this.hurtFlash = Math.min(1, this.hurtFlash + share * 3);
      // Chip damage from a regen tick or a DoT is not a hit worth feeling.
      if (share >= 0.02) haptic('hurt');
      this.heat = Math.min(1, this.heat + share * 2.5);
    }
    this.lastHp = this.monster.hp;

    if (!this.monster.alive) {
      if (!this.reviveAdUsed && this.ads.isRewardedAdAvailable()) {
        this.reviveView.phase = 'offer';
        this.reviveElapsed = 0;
        this.state = 'revive';
        return;
      }
      this.finishRun();
      return;
    }

    if (!this.exitReady && this.checkStalledRoom(simDt)) {
      for (const human of world.humans) human.alive = false;
      // The guard exists to end a broken room, not open a fresh one.
      this.reinforcementsSpawned = true;
    }

    // Cached once per simulation step rather than rescanned every render frame in
    // `updateAudio` — boss presence only ever changes here (spawn/death/stall-kill),
    // never between one fixed step and the next.
    this.bossAlive = world.humans.some((h) => h.alive && h.archetype.role === 'boss');

    this.updateTutorial(simDt);

    if (this.hordeLevel !== null) this.checkHordeProgress(simDt);
    else this.checkRoomProgress();
  }

  /** What the tutorial needs to know about the run this step. */
  private tutorialContext(): TutorialContext {
    const world = this.world;
    const monster = this.monster;
    const sight = TUTORIAL_RELIC_SIGHT * TUTORIAL_RELIC_SIGHT;
    return {
      shownFor: this.lessonShownFor,
      distanceTravelled: this.tracker.distanceTravelled,
      totalKills: this.tracker.totalKills,
      dashesUsed: this.tracker.dashesUsed,
      buildingsDestroyed: this.tracker.buildingsDestroyed,
      buildingsStanding: world.buildings.filter((b) => b.alive).length,
      soulsCollected: this.tracker.soulsCollected,
      healthFraction: monster.healthFraction,
      relicInSight: world.pickups.some(
        (p) => p.alive && p.kind === 'boon' && (p.x - monster.x) ** 2 + (p.y - monster.y) ** 2 < sight,
      ),
      relicsTaken: monster.boonsTaken,
      bossAlive: world.humans.some((h) => h.alive && h.archetype.role === 'boss'),
      humansAlive: world.livingHumans,
    };
  }

  /**
   * Advance the tutorial one simulation step: finish the lesson on screen if the
   * player has done it, otherwise pick the next one whose moment has come. Runs
   * on simulation time, so a paused game or an open card draft doesn't count as
   * time spent reading.
   */
  private updateTutorial(dt: number): void {
    if (!this.meta.settings.tips || this.cinema.active) {
      this.lesson = null;
      return;
    }

    if (this.lessonDoneFor > 0) {
      this.lessonDoneFor = Math.max(0, this.lessonDoneFor - dt);
      if (this.lessonDoneFor > 0) return;
      this.lesson = null;
    }

    const ctx = this.tutorialContext();

    if (this.lesson && this.lessonBase) {
      this.lessonShownFor += dt;
      ctx.shownFor = this.lessonShownFor;
      if (!lessonComplete(this.lesson, relativeTo(ctx, this.lessonBase))) return;

      this.meta.tutorial.add(this.lesson.id);
      this.meta.save();
      // Only steps earn the confirmation beat — a tip that simply timed out was
      // never something the player did, and ticking it off would read as praise.
      if (this.lesson.kind === 'step') {
        this.lessonDoneFor = LESSON_DONE_SECONDS;
        this.sound.cardPick();
        return;
      }
      this.lesson = null;
    }

    const next = nextLesson(ctx, this.meta.tutorial);
    if (!next) return;
    this.lesson = next;
    this.lessonShownFor = 0;
    this.lessonBase = baselineOf(ctx);
  }

  /** The tutorial card as the HUD should draw it this frame, or null. */
  private coachCard(): CoachCard | null {
    const lesson = this.lesson;
    if (!lesson) return null;

    const touch = this.touchActive();
    const done = this.lessonDoneFor > 0;
    const stepIndex = STEPS.indexOf(lesson);
    const fadeIn = clamp(this.lessonShownFor / 0.35, 0, 1);
    const fadeOut = done ? clamp(this.lessonDoneFor / 0.3, 0, 1) : 1;

    const moveKeys = (['up', 'left', 'down', 'right'] as const)
      .map((action) => keyLabel(this.input.codesFor(action)[0]))
      .join(' ');
    const dashKey = keyLabel(this.input.codesFor('dash')[0]);
    const variant = touch && hasTouchVariant(lesson.id) ? 'touch' : 'body';

    return {
      title: t(`tutorial.${lesson.id}.title`),
      body: t(`tutorial.${lesson.id}.${variant}`, { keys: moveKeys, key: dashKey }),
      step: stepIndex >= 0 ? stepIndex + 1 : null,
      steps: STEPS.length,
      alpha: Math.min(fadeIn, fadeOut),
      done,
    };
  }

  /**
   * Anti-softlock guard.
   *
   * A settlement must always be completable. Generation tries hard to guarantee it
   * — turrets get open ground, defenders charge out of stalemates — but any future
   * unit or layout could still strand a survivor somewhere neither side can reach.
   * If nothing at all has happened for a long stretch, the room is declared won
   * rather than trapping the player forever.
   */
  private checkStalledRoom(dt: number): boolean {
    const progressed =
      this.tracker.totalDamageDealt !== this.stallDamageMark ||
      this.tracker.totalKills !== this.stallKillMark;

    if (progressed) {
      this.stallDamageMark = this.tracker.totalDamageDealt;
      this.stallKillMark = this.tracker.totalKills;
      this.stallTimer = 0;
      return false;
    }

    this.stallTimer += dt;
    return this.stallTimer > STALL_TIMEOUT;
  }

  /**
   * Whether this room is won. Normally: nobody left alive. Under Carnage: nobody left
   * to fight and the people broken (`settlementFalls`) — the last few villagers are
   * never hunted.
   */
  private settlementDown(): boolean {
    const world = this.world;
    if (!this.carnageRoom) return world.livingHumans === 0;
    let defenders = 0;
    let civilians = 0;
    for (const human of world.humans) {
      // A messenger on the run is a chase of its own, not part of the settlement's nerve.
      if (!human.alive || human.routed || human.carryingAlarm) continue;
      if (human.archetype.role === 'civilian') civilians++;
      else defenders++;
    }
    return settlementFalls({ defendersAlive: defenders, civiliansAlive: civilians, civiliansAtStart: this.civiliansAtStart });
  }

  /** Carnage: the survivors scatter and the houses go up. */
  private breakSettlement(): void {
    const world = this.world;
    for (const human of world.humans) if (human.alive && !human.carryingAlarm) human.rout(world);
    const plan = this.currentPlan;
    const kills = this.tracker.totalKills - this.roomKillsAtStart;
    this.showBanner(
      t('text.settlementFallen'),
      `${(plan?.name ?? '').toUpperCase()} · ${t('resultStat.killedHumans').toLowerCase()} ${kills}`,
      '#d8343c',
    );
    for (const building of world.buildings) {
      if (!building.alive || building.profile.indestructible || building.profile.kind === 'palisade' || building.profile.kind === 'wall') continue;
      building.ignite(CARNAGE.fallFireSeconds);
    }
    world.camera.shake(8);
  }

  /**
   * Carnage: the monster's body is a weapon against anyone who can't fight back. A
   * villager it walks into dies — the crowd parts or is crushed, which is the whole
   * point of putting one there.
   */
  private trample(): void {
    const world = this.world;
    const monster = this.monster;
    if (!monster.alive) return;
    for (const human of world.humans) {
      if (!human.alive || human.routed || human.archetype.role !== 'civilian') continue;
      const dx = human.x - monster.x;
      const dy = human.y - monster.y;
      const reach = monster.radius + human.radius + 4;
      if (dx * dx + dy * dy > reach * reach) continue;
      human.takeDamage(
        {
          packets: [{ type: 'physical', amount: human.maxHp * 4 }],
          sourceLabel: t('effect.trample'),
          kind: 'attack',
          knockback: 260,
          dirX: dx,
          dirY: dy,
          dodgeable: false,
        },
        world,
        monster,
      );
    }
  }

  private checkRoomProgress(): void {
    const world = this.world;

    if (!this.exitReady) {
      if (!this.settlementDown()) return;

      const plan = this.currentPlan;
      if (plan && !this.reinforcementsSpawned && plan.reinforcements.length > 0) {
        this.reinforcementsSpawned = true;
        this.spawnHumans(plan.reinforcements, this.roomIndex, true);
        world.camera.shake(6);
        // "This one is different" horn — exactly the read a second wave needs.
        this.sound.bossSpawn(this.monster);
        world.texts.add(
          this.monster.x,
          this.monster.y - 60,
          t('text.reinforcementsArrived'),
          '#c0343c',
          22,
          1,
        );
        return;
      }

      this.exitReady = true;
      world.cleared = true;
      world.camera.shake(4);
      this.sound.roomCleared();
      if (this.carnageRoom) this.breakSettlement();
      this.endForetaste();

      // Sweep the battlefield: every soul still lying around comes to you. Souls
      // are experience now, so losing track of them would silently cost levels.
      for (const pickup of world.pickups) pickup.forceAttract();

      // The boss-kill banner already says it, larger — a second line on top of it
      // would only collide with it. Carnage has a banner of its own (`breakSettlement`).
      if (this.bossKillElapsed === null && !this.carnageRoom) world.texts.add(
        this.monster.x,
        this.monster.y - 60,
        t('text.settlementFallen'),
        '#d8a13a',
        22,
        1,
      );
      return;
    }

    const plan = this.currentPlan;
    if (!plan) return;
    const exit = plan.exit;
    const distance = Math.hypot(this.monster.x - exit.x, this.monster.y - exit.y);
    if (distance < 46) {
      this.sound.portal(this.monster);
      // Levels banked during the fight are spent here, at the door out — not mid-fight.
      if (this.offerCards()) return;
      this.completeRoom();
    }
  }

  /**
   * Horde's win condition: there is no portal to walk to, only the clock. Waves
   * land on a timer and levelling can't wait for a door that doesn't exist, so a
   * banked level is drafted the instant it's earned — `state === 'cards'` already
   * freezes the whole simulation (see `update()`'s switch), which pauses the wave
   * clock and spawn timer along with everything else for free.
   */
  private checkHordeProgress(dt: number): void {
    const level = this.hordeLevel;
    if (level === null) return;

    this.hordeElapsed += dt;
    const tier = hordeDifficultyTier(this.hordeElapsed, level);
    this.roomIndex = Math.floor(tier);

    this.hordeEvents.update(dt, {
      world: this.world,
      rng: this.runRng,
      tier,
      buildingHpScale: 1 + this.roomIndex * BUILDING_HP_SCALE_PER_ROOM_INDEX,
      gates: this.hordeSpawnPoints,
      spawnFlank: (gates, sizeScale) => {
        const spawns = rollHordeWave(this.hordeElapsed, this.hordeWaveNumber, level, gates, this.runRng, sizeScale);
        this.spawnHumans(spawns, tier, true);
        this.sound.bossSpawn(this.monster);
      },
      rewardConvoy: (souls, heal) => {
        this.monster.gainSouls(souls, this.world);
        this.monster.heal(this.monster.maxHp * heal, this.world, t('hordeEvent.convoy.name'));
        this.sound.roomCleared();
      },
    });

    this.hordeSpawnTimer -= dt;
    // A beat of warning before a wave actually lands — it can now arrive from any
    // edge of the arena, so a pulse on the HUD counter (see `drawHud`) plus the
    // horn/shake on actual arrival below are what keep that fair.
    if (!this.hordeWarning && this.hordeSpawnTimer <= HORDE_WAVE_CONFIG.warningLeadSeconds) {
      this.hordeWarning = true;
      this.hordeWarningElite = isEliteWave(this.hordeWaveNumber);
    }
    if (this.hordeSpawnTimer <= 0) {
      this.hordeSpawnTimer += this.hordeWaveInterval();
      this.hordeWarning = false;
      const elite = this.hordeWarningElite;
      this.hordeWarningElite = false;
      const spawns = rollHordeWave(this.hordeElapsed, this.hordeWaveNumber, level, this.hordeSpawnPoints, this.runRng);
      this.hordeWaveNumber++;
      const spawned = this.spawnHumans(spawns, tier, true);
      // A new elite wave's champions replace any the last one left standing.
      if (elite) this.hordeChampions = spawned.filter((_, i) => spawns[i]!.champion === true);
      this.camera.shake(elite ? 9 : 5);
      // Same "this one is different" horn the campaign's reinforcement wave uses —
      // exactly the read a fresh wave needs here too.
      this.sound.bossSpawn(this.monster);
    }

    if (this.monster.pendingLevels > 0) {
      this.offerCards();
      return;
    }

    // An elite wave's champions all down: the Horde pays in trophies.
    if (this.hordeChampions.length > 0 && this.hordeChampions.every((h) => !h.alive)) {
      this.hordeChampions = [];
      if (this.offerTrophies()) return;
    }

    if (this.hordeElapsed >= this.hordeTargetSeconds) {
      this.tracker.outcome = 'victory';
      this.finishRun();
    }
  }

  /** Seconds between waves — stretched by every `horde-slow-bell` taken. */
  private hordeWaveInterval(): number {
    const bells = this.skillPool.takenCount('horde-slow-bell');
    return HORDE_WAVE_CONFIG.spawnIntervalSeconds * Math.pow(SLOW_BELL_INTERVAL_SCALE, bells);
  }

  /** Open a trophy choice. Returns false if there was nothing to offer. */
  private offerTrophies(): boolean {
    this.pendingTrophies = drawTrophies(this.runRng, (id) => this.skillPool.takenCount(id), HORDE_TROPHY_CONFIG.choices);
    if (this.pendingTrophies.length === 0) return false;
    this.sound.levelUp();
    this.state = 'trophy';
    return true;
  }

  private drawTrophyScreen(): void {
    const result = drawCardSelect(this.ui, this.input, this.pendingTrophies, {
      title: t('trophy.title'),
      subtitle: t('trophy.subtitle'),
      rerollCost: 0,
      souls: this.monster.souls,
      canReroll: false,
      stats: this.monster.stats,
    });
    if (result.picked < 0) return;
    const trophy = this.pendingTrophies[result.picked];
    if (!trophy) return;

    this.sound.cardPick();
    this.skillPool.acquire(trophy, this.monster.stats);
    this.tracker.recordSkill(trophy.id, trophy.name, trophy.rarity);
    this.analytics.design(['horde', 'trophy', trophy.id]);
    if (trophy.id === 'horde-second-breath') {
      this.monster.heal(this.monster.maxHp * SECOND_BREATH_HEAL, this.world, trophy.name);
    }
    this.monster.syncMaxHp(true);
    this.pendingTrophies = [];
    this.state = 'hordePlaying';
  }

  // ---- draw ----------------------------------------------------------------

  private draw(delta: number): void {
    this.renderer.begin();
    this.drawFrame(delta);
    if (this.meta.settings.showFrameCost) this.drawFrameCost();
  }

  /**
   * Frame cost in the corner.
   *
   * Drawn after everything else and never over the middle of the screen: a diagnostic
   * that covers the thing being diagnosed is worse than none.
   */
  private drawFrameCost(): void {
    const budget = 1000 / 60;
    const over = this.frameCostMs > budget;
    this.ui.text(`${this.frameCostMs.toFixed(1)} ms`, this.ui.width - 12, 12, {
      size: 11,
      color: over ? PALETTE.bad : PALETTE.dim,
      align: 'right',
      baseline: 'top',
    });
  }

  private drawFrame(delta: number): void {

    if (this.state === 'menu' && this.needsConsent) {
      drawMenuBackdrop(this.ui, this.menuTime);
      const answer = drawConsent(this.ui);
      if (answer !== 'none') {
        this.meta.settings.analytics = answer === 'allow';
        this.meta.settings.analyticsAsked = true;
        this.meta.save();
      }
      this.applyCursor();
      return;
    }

    if (this.state === 'menu' && this.meta.tributePending > 0 && !this.cinema.active) {
      drawMenuBackdrop(this.ui, this.menuTime);
      if (this.tributeAd === 'none' && this.ads.isRewardedAdAvailable()) this.tributeAd = 'offer';
      const answer = drawTributeOffer(this.ui, this.meta.tributePending, this.tributeAd);
      if (answer === 'take') this.bankTribute(1);
      if (answer === 'double' && this.tributeAd === 'offer') {
        this.tributeAd = 'watching';
        this.analytics.ad('show', 'tribute', this.ads.sdkName);
        this.ads
          .showRewardedAd()
          .then((result) => {
            this.reportAdResult(result, 'tribute');
            if (result === 'completed') this.bankTribute(2);
            else this.tributeAd = result === 'unavailable' ? 'none' : 'offer';
          })
          .catch(() => {
            this.tributeAd = 'none';
          });
      }
      this.applyCursor();
      return;
    }

    if (this.state === 'menu') {
      // The menu widget edits the profile directly; push the result into the mix.
      this.audio.setVolume(this.meta.volume);
      this.audio.setMuted(this.meta.muted);
      this.ambience.quiet();

      if (this.seedEntryOpen) drawMenuBackdrop(this.ui, this.menuTime);
      else this.runMenu();
      this.applyCursor();
      return;
    }

    if (this.state === 'lair') {
      drawMenuBackdrop(this.ui, this.menuTime);
      if (drawLair(this.ui, this.input, this.meta, this.lairView, this.menuTime) === 'back') this.state = 'menu';
      this.applyCursor();
      return;
    }

    if (this.state === 'bestiary') {
      drawMenuBackdrop(this.ui, this.menuTime);
      if (drawBestiary(this.ui, this.input, this.meta, this.bestiaryView, this.menuTime)) this.state = 'menu';
      this.applyCursor();
      return;
    }

    if (this.state === 'ascension') {
      drawMenuBackdrop(this.ui, this.menuTime);
      if (drawAscensionMenu(this.ui, this.input, this.meta, this.ascensionView)) this.state = 'menu';
      this.applyCursor();
      return;
    }

    if (this.state === 'hordeMenu') {
      drawMenuBackdrop(this.ui, this.menuTime);
      const result = drawHordeMenu(this.ui, this.input, this.meta, this.hordeMenuView);
      if (result.back) this.state = 'menu';
      if (result.board) this.openBoard('hordeMenu', hordeWeekKey(), null, 'horde');
      else if (result.play >= 0) this.beginHordeRun(result.play);
      this.applyCursor();
      return;
    }

    if (this.state === 'settings') {
      // Over a frozen arena when opened mid-run, over the title backdrop otherwise —
      // so pausing to change a setting never hides where you were.
      if (this.settingsReturnState === 'menu') {
        drawMenuBackdrop(this.ui, this.menuTime);
      } else {
        const behind = this.currentPlan;
        if (behind) this.renderer.drawWorld(this.world, this.camera, behind.exit, this.exitReady, this.stepRemainder);
      }

      if (drawSettings(this.ui, this.input, this.meta, this.settingsView) === 'back') {
        this.state = this.settingsReturnState;
      }
      this.applyCursor();
      return;
    }

    if (this.state === 'board') {
      drawMenuBackdrop(this.ui, this.menuTime);
      if (drawBoard(this.ui, this.input, this.boardView, this.boardDay, this.boardMode) === 'back') this.state = this.boardReturn;
      this.applyCursor();
      return;
    }

    if (this.state === 'trials') {
      drawMenuBackdrop(this.ui, this.menuTime);
      if (drawAchievements(this.ui, this.input, this.meta, this.trialsView) === 'back') {
        this.state = 'menu';
      }
      this.applyCursor();
      return;
    }

    if (this.state === 'lifetime') {
      drawMenuBackdrop(this.ui, this.menuTime);
      const action = drawLifetime(this.ui, this.input, this.meta, this.lifetimeView);
      if (action === 'back') this.state = 'menu';
      if (action === 'reset') {
        this.meta.reset();
        this.state = 'menu';
      }
      this.applyCursor();
      return;
    }

    // Between-stop screens stand alone: there is no arena behind them, and before
    // the first fight there is no world to draw at all.
    if (this.state === 'map' || this.state === 'market' || this.state === 'cursed' || this.state === 'event') {
      this.drawBetweenStops();
      if (!this.cinema.hideHud) this.drawPauseIcon();
      this.applyCursor();
      return;
    }

    // The arena and its HUD are drawn only when the current stop actually has one.
    // A card draft can be opened from the market, where there is no world at all —
    // the modal screens below must still run in that case.
    const plan = this.currentPlan;
    if (plan) {
      this.renderer.drawWorld(this.world, this.camera, plan.exit, this.exitReady, this.stepRemainder);

      const boss = this.world.humans.find((h) => h.alive && h.archetype.role === 'boss');

      if (!this.cinema.hideHud) drawHud(this.ui, {
        monster: this.monster,
        rageKey: keyLabel(this.input.codesFor('rage')[0]),
        tracker: this.tracker,
        roomIndex: this.roomIndex,
        totalRooms: this.totalRunRooms,
        roomName: plan.name,
        humansAlive: this.world.livingHumans,
        humansTotal: this.humansAtRoomStart,
        cleared: this.exitReady,
        skills: this.skillPool.takenList,
        hurtFlash: this.hurtFlash,
        elapsed: this.tracker.elapsed,
        coach: this.cinema.hideHud ? null : this.coachCard(),
        bossName: boss ? boss.archetype.name : null,
        bossHealth: boss ? boss.healthFraction : 0,
        touchActive: this.touchActive(),
        survival:
          this.hordeLevel !== null
            ? {
                elapsed: this.hordeElapsed,
                // Endless: no target, so the bar counts down to the next wave instead.
                target: this.hordeEndless ? 0 : this.hordeTargetSeconds,
                wave: this.hordeWaveNumber,
                warning: this.hordeWarning,
                elite: this.hordeWarningElite,
                nextWave: 1 - clamp(this.hordeSpawnTimer / this.hordeWaveInterval(), 0, 1),
                objective: this.hordeEvents.objective(),
              }
            : undefined,
        progressLabel:
          this.bossRushStage !== null
            ? t('bossRush.progress', { i: this.bossRushStage + 1, n: BOSS_RUSH_STAGES.length })
            : undefined,
      });

      if (this.roomIntroTimer > 0 && this.bossKillElapsed === null && !this.cinema.hideHud) {
        const progress = 1 - this.roomIntroTimer / ROOM_INTRO_DURATION;
        drawRoomIntro(this.ui, plan.name, this.roomIndex, progress);
      }

      if (this.banner.timer > 0 && this.bossKillElapsed === null && !this.cinema.hideHud) {
        if (this.roomIntroTimer <= 0) drawCenterBanner(this.ui, this.banner.title, this.banner.sub, this.banner.color, 1 - this.banner.timer / BANNER_SECONDS);
      }

      if (this.bossKillElapsed !== null && !this.cinema.hideHud) {
        drawBossSlain(this.ui, this.bossKillName, this.bossKillElapsed / BOSS_KILL_DURATION, this.bossKillColor);
      }
    }

    switch (this.state) {
      case 'playing':
      case 'hordePlaying':
        if (this.showBuildSheet) {
          drawBuildSheet(this.ui, this.monster, this.tracker, this.skillPool.takenList);
        }
        if (!this.cinema.active) drawTouchControls(this.ui, this.input, this.meta.settings.touchControls, this.meta.settings.leftHanded, {
          meter: this.monster.rageMeter,
          active: this.monster.rageActive,
        });
        break;

      case 'cards':
        this.drawCardScreen();
        break;

      case 'trophy':
        this.drawTrophyScreen();
        break;

      case 'mutation':
        this.drawMutationScreen();
        break;

      case 'pause': {
        const action = drawPause(this.ui, this.touchActive());
        if (action === 'resume' || this.input.consumePress('pause')) this.state = this.pauseReturnState;
        if (action === 'settings') {
          this.settingsReturnState = 'pause';
          this.state = 'settings';
        }
        if (action === 'menu') {
          this.tracker.outcome = 'death';
          this.tracker.killedBy = t('source.retreat');
          this.quitting = true;
          this.finishRun();
        }
        break;
      }

      case 'revive': {
        const action = drawReviveOffer(this.ui, this.reviveView, this.reviveElapsed);
        if (action === 'watch') {
          this.reviveView.phase = 'watching';
          this.reviveElapsed = 0;
          this.analytics.ad('show', 'revive', this.ads.sdkName);
          // A real network's promise is more likely to reject on failure than resolve
          // with a sentinel — caught the same way, so a rejected ad ends the run
          // instead of leaving the offer screen stuck waiting forever.
          this.ads
            .showRewardedAd()
            .then((result) => this.resolveRevive(result))
            .catch(() => this.resolveRevive('unavailable'));
        }
        if (action === 'decline') {
          this.analytics.design(['ad', 'revive', 'declined']);
          this.finishRun();
        }
        break;
      }

      case 'results': {
        const action = drawResults(this.ui, this.input, this.tracker, this.soulsAtRunStart, this.meta, {
          daily: this.isDailyRun,
          earned: this.earnedTrials,
          horde:
            this.hordeLevel !== null
              ? {
                  level: this.hordeLevel,
                  wave: this.hordeWaveNumber,
                  newRecord: this.hordeNewRecord,
                  endless: this.hordeEndless,
                  seconds: this.hordeElapsed,
                }
              : undefined,
          bossRush:
            this.bossRushStage !== null
              ? { defeated: this.bossRushDefeated, total: BOSS_RUSH_STAGES.length, newRecord: this.bossRushNewRecord }
              : undefined,
          ascension: { level: this.ascension.level, opened: this.ascensionOpened },
          doubleSouls: this.doubleSouls,
          quests: this.meta.lastQuestsCompleted,
          streak: { count: this.meta.streak.count, reward: this.meta.lastStreakReward },
          epithet: t(`epithet.${this.runEpithetId}`),
          challenge:
            this.challengeRun && this.challengeRun.kills !== null
              ? { theirs: this.challengeRun.kills, yours: this.tracker.totalKills }
              : undefined,
          board: this.boardSubmit,
          goal: nextGoal(this.meta.unlocked, this.meta.souls),
        }, this.resultsView);
        if (action === 'share') this.shareRun();
        if (action === 'submit' && (this.boardSubmit.phase === 'offer' || this.boardSubmit.phase === 'failed')) this.submitBoard();
        if (action === 'board') {
          const day = this.boardMode === 'horde' ? this.hordeBoardWeek : this.dailyDay;
          this.openBoard('results', day, this.boardSubmitted, this.boardMode);
        }
        if (action === 'double' && this.doubleSouls === 'offer') {
          this.doubleSouls = 'watching';
          this.analytics.ad('show', 'double_souls', this.ads.sdkName);
          this.ads
            .showRewardedAd()
            .then((result) => this.resolveDoubleSouls(result))
            .catch(() => this.resolveDoubleSouls('unavailable'));
        }
        // "Again" after a daily replays the same day's seed — that is the whole
        // point of a daily: the run stays fixed, only you change. "Again" after a
        // Horde attempt replays the same level, win or lose — the ladder only
        // moves forward on a win (`recordHordeResult`), so a loss just gets
        // another go at the same rung.
        if ((action === 'again' || action === 'menu') && !this.interstitialPlaying) {
          const leave = (): void => {
            if (action === 'menu') {
              this.state = 'menu';
              return;
            }
            if (this.bossRushStage !== null) this.beginBossRush();
            else if (this.hordeLevel !== null) this.beginHordeRun(this.hordeLevel);
            else if (this.isDailyRun) this.beginRun(dailySeed(), true);
            else if (this.challengeRun) this.beginChallenge(this.challengeRun);
            else this.beginRun();
          };
          if (this.interstitialDue()) {
            // On the way out of the results, never over them: the run is scored and
            // banked, and the next thing waits for the ad to close.
            this.interstitialPlaying = true;
            this.analytics.design(['ad', 'interstitial', 'show']);
            void this.ads.showInterstitial().finally(() => {
              this.interstitialPlaying = false;
              this.runsSinceInterstitial = 0;
              this.lastInterstitialMs = performance.now();
              leave();
            });
          } else {
            leave();
          }
        }
        break;
      }
    }

    this.applyCursor();
    void delta;
  }

  /** The map, the den and the altar — everything that happens between fights. */
  private drawBetweenStops(): void {
    switch (this.state) {
      case 'map': {
        const reachable = reachableFrom(this.runMap, this.currentNodeId).filter(
          (node) => !this.visitedNodes.has(node.id),
        );

        // Nowhere left to go should be impossible by construction; treat it as a
        // finished run rather than a soft lock if it ever happens.
        if (reachable.length === 0) {
          this.tracker.outcome = 'victory';
          this.finishRun();
          return;
        }

        // The run's very first stop is a choice of one: showing a map to pick the only
        // node on it is a screen and a tap between "Hunt" and the first fight. Later
        // acts keep theirs — the act title is a ceremony, and they follow a boss.
        if (
          this.currentNodeId === null &&
          reachable.length === 1 &&
          this.biome === 1 &&
          this.biomeStartDepth === 0
        ) {
          this.enterNode(reachable[0]!.id);
          return;
        }

        const mapResult = drawRunMap(this.ui, this.input, this.runMap, this.mapView, {
          currentNodeId: this.currentNodeId,
          reachable,
          visited: this.visitedNodes,
          time: this.mapTime,
          biome: this.biome,
          depthOffset: this.biomeStartDepth,
          omen: this.omen
            ? { name: t(`omen.${this.omen.id}.name`), facts: this.omenFactsLine(this.omen), color: this.omen.color }
            : undefined,
        });
        if (mapResult.picked >= 0 && reachable.some((node) => node.id === mapResult.picked)) {
          this.enterNode(mapResult.picked);
        } else if (mapResult.back) {
          // Straight to the title screen, not the results report — this is a "never
          // mind, get me out" button, not a run worth reading a summary of. The run
          // still counts for lifetime stats and souls; it just skips the screen.
          this.tracker.outcome = 'death';
          this.tracker.killedBy = t('source.retreat');
          this.quitting = true;
          this.finishRun();
          this.state = 'menu';
        }
        break;
      }

      case 'market': {
        const result = drawMarket(this.ui, this.input, this.marketOffers, this.monster.souls);
        if (result.bought >= 0) this.buyOffer(result.bought);
        else if (result.left) this.returnToMap();
        break;
      }

      case 'event': {
        if (!this.eventView) {
          this.returnToMap();
          break;
        }
        this.eventView.souls = this.monster.souls;
        const action = drawEvent(this.ui, this.eventView);
        if (action.kind === 'choose') this.chooseEvent(action.index);
        if (action.kind === 'continue') this.leaveEvent();
        break;
      }

      case 'cursed': {
        const result = drawCursedAltar(this.ui, this.input, this.cursedOffers);
        if (result.taken >= 0) this.takeCursedOffer(result.taken);
        else if (result.left) {
          this.cursedOffers = [];
          this.returnToMap();
        }
        break;
      }

      default:
        break;
    }
  }

  private drawCardScreen(): void {
    const rerollCost = 20 + this.roomIndex * 12;
    const remaining = this.monster.pendingLevels;
    // The ad reroll only makes sense on a draft the market sold — a level-up draft
    // is already free, so trading an ad for a second free reroll there would just be
    // a way to skip the souls cost this same draft charges everywhere else.
    const atMarket = this.cardsReturnState === 'market';
    const result = drawCardSelect(this.ui, this.input, this.pendingCards, {
      title: this.giftDrafts > 0 ? t(`${this.giftKind}.title`) : t('cardDraft.title', { n: this.monster.level - remaining + 1 }),
      subtitle:
        this.giftDrafts > 0
          ? t(`${this.giftKind}.subtitle`, { n: this.giftDrafts })
          : remaining > 1
            ? t('cardDraft.subtitleMulti', { n: remaining })
            : t('cardDraft.subtitleSingle'),
      rerollCost,
      souls: this.monster.souls,
      canReroll: true,
      stats: this.monster.stats,
      adReroll: atMarket
        ? {
            available: !this.cardAdRerollUsed && !this.cardAdRerollPending && this.ads.isRewardedAdAvailable(),
            pending: this.cardAdRerollPending,
          }
        : undefined,
    });

    if (result.rerolled && this.monster.souls >= rerollCost) {
      this.monster.souls -= rerollCost;
      this.analytics.design(['card', 'reroll', 'souls'], rerollCost);
      this.rerollPendingCards();
      return;
    }

    if (
      result.adRerolled &&
      atMarket &&
      !this.cardAdRerollUsed &&
      !this.cardAdRerollPending &&
      this.ads.isRewardedAdAvailable()
    ) {
      this.cardAdRerollPending = true;
      this.analytics.ad('show', 'reroll', this.ads.sdkName);
      this.ads
        .showRewardedAd()
        .then((adResult) => this.resolveCardAdReroll(adResult))
        .catch(() => this.resolveCardAdReroll('unavailable'));
      return;
    }

    if (result.picked < 0) return;

    const card = this.pendingCards[result.picked];
    if (!card) return;

    this.sound.cardPick();
    this.skillPool.acquire(card, this.monster.stats);
    this.tracker.recordSkill(card.id, card.name, card.rarity);
    this.analytics.design(['card', 'pick', atMarket ? 'market' : 'level', card.id]);
    // Max-HP changes from a card grant the new health immediately.
    this.monster.syncMaxHp(true);
    this.pendingCards = [];

    // A draft bought at the market is not a level-up; it costs souls, not a level.
    if (this.cardsReturnState !== null) {
      const back = this.cardsReturnState;
      this.cardsReturnState = null;
      this.state = back;
      return;
    }

    this.monster.pendingLevels = Math.max(0, this.monster.pendingLevels - 1);
    if (this.giftDrafts > 0) this.giftDrafts--;
    // Several levels can be banked at once; keep drafting until they are spent.
    if (this.monster.pendingLevels > 0 && this.offerCards()) return;

    // A draft opened going into a fight (the boss rush) goes back to that fight.
    if (this.draftResumeState !== null) {
      this.state = this.draftResumeState;
      this.draftResumeState = null;
      return;
    }

    // Horde drafts mid-fight — there is no room to complete, just a wave clock to
    // unpause. The campaign only ever reaches this screen at the portal, with the
    // fight already over, so it resumes the room-completion sequence instead.
    if (this.hordeLevel !== null) {
      this.state = 'hordePlaying';
      return;
    }
    this.completeRoom();
  }

  private rerollPendingCards(): void {
    this.pendingCards = this.skillPool.draw(3, {
      taken: new Map(),
      stats: this.monster.stats,
      depth: this.roomIndex,
    });
  }

  /**
   * Called once the market's ad-reroll promise settles.
   *
   * Guarded on the state still being 'cards' for the same reason `resolveRevive` is:
   * a frame error or a menu bail can have moved the player on by the time a real
   * network's video finishes.
   */
  private resolveCardAdReroll(result: AdResult): void {
    this.cardAdRerollPending = false;
    this.reportAdResult(result, 'reroll');
    if (this.state !== 'cards') return;
    // Spent only by an ad actually watched to the end — a skipped or failed one
    // leaves the offer standing, since the player got nothing for it.
    if (result === 'completed') {
      this.cardAdRerollUsed = true;
      this.rerollPendingCards();
    }
  }

  /** 'declined' is the player closing the ad early — not a failure to show one. */
  /** The week an endless stand is ranked in — fixed at its end, so Monday can't move it. */
  private hordeBoardWeek = '';

  /** Send the daily or endless stand that just ended to its board. */
  private submitBoard(): void {
    this.boardSubmit = { phase: 'sending', rank: null, total: 0 };
    const tr = this.tracker;
    if (this.boardMode === 'horde' && !this.hordeBoardWeek) this.hordeBoardWeek = hordeWeekKey();
    const run =
      this.boardMode === 'horde'
        ? {
            mode: 'horde' as const,
            day: this.hordeBoardWeek,
            seed: 0,
            rooms: 0,
            kills: tr.totalKills,
            seconds: Math.max(5, Math.floor(this.hordeElapsed)),
            victory: false,
            species: this.meta.speciesId,
            wave: this.hordeWaveNumber,
          }
        : {
            day: this.dailyDay,
            seed: tr.seed,
            rooms: tr.roomsCleared,
            kills: tr.totalKills,
            seconds: Math.max(5, Math.round(tr.elapsed)),
            victory: tr.outcome === 'victory',
            species: this.meta.speciesId,
          };
    void submitRun(run).then((response) => {
      if (this.state !== 'results' || this.boardSubmit.phase !== 'sending') return;
      this.boardSubmitted = response;
      this.boardSubmit = response
        ? { phase: 'sent', rank: response.rank, total: response.total }
        : { phase: 'failed', rank: null, total: 0 };
      this.analytics.design(['board', response ? 'submitted' : 'failed']);
    });
  }

  /** Show a day's (or an endless week's) board, from data already in hand or fetched now. */
  private openBoard(from: GameState, day: string, data: BoardResponse | null = null, mode: BoardMode = 'daily'): void {
    Object.assign(this.boardView, newBoardView());
    this.boardDay = day;
    this.boardMode = mode;
    this.boardReturn = from;
    this.state = 'board';
    if (data) {
      this.boardView.data = data;
      this.boardView.status = 'ready';
      return;
    }
    const view = this.boardView;
    void fetchBoard(day).then((response) => {
      // Only if this is still the board that asked.
      if (this.boardView !== view || this.boardDay !== day) return;
      view.data = response;
      view.status = response ? 'ready' : 'error';
    });
  }

  /**
   * The ad for a second helping of souls has settled. Paid into the bank the moment
   * it completes, and saved — the results screen may be left before the next save.
   * Guarded like the revive: by the time a long ad ends the player may have moved on,
   * and a new run's results must not be the ones doubled.
   */
  private resolveDoubleSouls(result: AdResult): void {
    if (this.state !== 'results' || this.doubleSouls !== 'watching') return;
    this.reportAdResult(result, 'double_souls');
    if (result !== 'completed') {
      // Nothing was watched, so nothing was spent: the offer stays for another try.
      this.doubleSouls = result === 'unavailable' ? 'none' : 'offer';
      return;
    }
    const bonus = this.soulsAtRunStart;
    this.meta.souls += bonus;
    this.meta.lifetime.totalSouls += bonus;
    this.meta.save();
    this.soulsAtRunStart += bonus;
    this.doubleSouls = 'done';
    this.sound.secondWind();
  }

  /**
   * The Dark Pact — a rewarded ad on the title screen that starts the hunt with
   * `PACT_CARDS` free drafts. Offered once the player knows what a draft is worth,
   * and never on a daily (identical for everyone) or over a run waiting to resume.
   */
  private pactAd: 'none' | 'watching' = 'none';
  /** A friend's seed that came by link, offered on the title screen until taken. */
  private pendingChallenge: Challenge | null = null;
  /** The friend's run this one is played against, if any. */
  private challengeRun: Challenge | null = null;
  private seedEntryOpen = false;

  /**
   * Take up a friend's run: their seed from the very start — first land, plain rung,
   * no checkpoint — so the lands and the map are the ones on their postcard.
   */
  private beginChallenge(challenge: Challenge): void {
    this.beginRun(challenge.seed, false, true);
    this.challengeRun = challenge;
    this.analytics.design(['challenge', 'start', challenge.kills === null ? 'typed' : 'link']);
  }

  private runMenu(): void {
    const view = this.menuView;
    if (this.input.consumePress('pause')) {
      if (view.confirm) view.confirm = null;
      else view.page = 'main';
    }
    const pending = this.pendingChallenge;
    const checkpoint = this.meta.canResumeCheckpoint
      ? { biome: this.meta.checkpointBiome, room: this.meta.checkpointDepth + 1 }
      : null;
    const pact = this.pactOffer();
    const action = drawMenu(this.ui, this.meta, view, this.menuTime, {
      resume: this.resumableRun ?? checkpoint,
      pact,
      challenge: pending ? { seed: seedLabel(pending.seed), kills: pending.kills } : null,
    });

    switch (action.kind) {
      case 'continue':
        if (this.resumableRun) this.resumeRun();
        else this.beginRun();
        break;
      case 'new':
      case 'daily':
        this.requestStart({ kind: action.kind });
        break;
      case 'biome':
        this.requestStart({ kind: 'biome', biome: action.biome });
        break;
      case 'pact':
        if (pact === 'offer') this.requestStart({ kind: 'pact' });
        break;
      case 'challenge':
        if (pending) this.requestStart({ kind: 'challenge', challenge: pending });
        break;
      case 'confirmed':
        view.confirm = null;
        if (this.pendingStart) this.startFresh(this.pendingStart);
        break;
      case 'seed':
        this.enterSeed();
        break;
      case 'horde':
        this.state = 'hordeMenu';
        break;
      case 'bossRush':
        this.beginBossRush();
        break;
      case 'ascension':
        this.ascensionView.scroll = 0;
        this.state = 'ascension';
        break;
      case 'bestiary':
        Object.assign(this.bestiaryView, newBestiaryView());
        this.state = 'bestiary';
        break;
      case 'stats':
        this.lifetimeView.scroll = 0;
        this.state = 'lifetime';
        break;
      case 'lair':
      case 'trials':
        this.state = action.kind;
        break;
      case 'board':
        this.openBoard('menu', dailyKey());
        break;
      case 'settings':
        this.settingsReturnState = 'menu';
        this.state = 'settings';
        break;
      case 'none':
        break;
    }
  }

  /** Begin a run from the menu, asking first if that ends something worth continuing. */
  private requestStart(start: FreshStart): void {
    const unfinished = this.resumableRun !== null;
    // A daily and a friend's seed leave the campaign's checkpoint where it is.
    const losesCheckpoint = start.kind !== 'daily' && start.kind !== 'challenge' && this.meta.canResumeCheckpoint;
    if (!unfinished && !losesCheckpoint) {
      this.startFresh(start);
      return;
    }
    this.pendingStart = start;
    this.menuView.confirm = { souls: unfinished };
  }

  private startFresh(start: FreshStart): void {
    if (start.kind === 'pact') {
      this.watchPact();
      return;
    }
    this.retireSuspendedRun();
    if (start.kind === 'daily') this.beginRun(dailySeed(), true);
    else if (start.kind === 'challenge') {
      this.pendingChallenge = null;
      this.beginChallenge(start.challenge);
    } else {
      // From the top of the chosen land: neither the old checkpoint nor a land
      // picked some other evening may quietly move the start.
      this.meta.clearCheckpoint();
      this.meta.chooseStartBiome(start.kind === 'biome' ? start.biome : 1);
      this.beginRun();
    }
  }

  /**
   * Score the unfinished run as if the player had picked it up and walked out of it:
   * starting over ends it, but the souls it gathered are already earned.
   */
  private retireSuspendedRun(): void {
    if (!this.resumableRun || !this.resumeRun()) return;
    this.tracker.outcome = 'death';
    this.tracker.killedBy = t('source.retreat');
    this.quitting = true;
    this.finishRun();
  }

  private enterSeed(): void {
    if (this.seedEntryOpen) return;
    this.seedEntryOpen = true;
    void openSeedEntry().then((seed) => {
      this.seedEntryOpen = false;
      if (seed !== null && this.state === 'menu') this.requestStart({ kind: 'challenge', challenge: { seed, kills: null } });
    });
  }
  /** Free drafts still owed — by the pact or an event — titled as theirs, not as levels. */
  private giftDrafts = 0;
  private giftKind: 'pact' | 'event' = 'pact';

  private pactOffer(): 'hidden' | 'offer' | 'watching' {
    if (this.pactAd === 'watching') return 'watching';
    if (this.cinema.active || this.resumableRun || this.meta.lifetime.runs < PACT_MIN_RUNS) return 'hidden';
    return this.ads.isRewardedAdAvailable() ? 'offer' : 'hidden';
  }

  private watchPact(): void {
    this.pactAd = 'watching';
    this.analytics.ad('show', 'pact', this.ads.sdkName);
    this.ads
      .showRewardedAd()
      .then((result) => {
        this.reportAdResult(result, 'pact');
        this.pactAd = 'none';
        if (result !== 'completed' || this.state !== 'menu') return;
        this.startFresh({ kind: 'new' });
        this.monster.pendingLevels += PACT_CARDS;
        this.giftDrafts = PACT_CARDS;
        this.giftKind = 'pact';
        this.draftResumeState = this.state;
        if (!this.offerCards()) this.draftResumeState = null;
        this.showBanner(t('pact.sealed'), t('pact.sealedSub', { n: PACT_CARDS }), '#b78cff');
      })
      .catch(() => {
        this.pactAd = 'none';
      });
  }

  /** The run as a picture with its seed on it, to the share sheet. */
  private shareRun(): void {
    const tracker = this.tracker;
    const canvas = renderPostcard({
      body: this.monster.drawnBody,
      kills: tracker.totalKills,
      rooms: tracker.roomsCleared,
      seconds: tracker.elapsed,
      souls: Math.floor(this.soulsAtRunStart),
      seedLine: this.isDailyRun
        ? t('results.dailySeed', { seed: seedLabel(tracker.seed) })
        : t('results.seed', { seed: seedLabel(tracker.seed) }),
      verdict: tracker.outcome === 'victory' ? t('postcard.victory') : t('postcard.death'),
      epithet: t(`epithet.${this.runEpithetId}`),
    });
    this.analytics.design(['share', 'postcard']);
    // Where the web version lives, the text carries a link that opens this very run.
    const base = import.meta.env.VITE_PUBLIC_URL;
    const text = t('postcard.text', { kills: tracker.totalKills, seed: seedLabel(tracker.seed) });
    void sharePostcard(canvas, base ? `${text}\n${challengeLink(base, tracker.seed, tracker.totalKills)}` : text);
  }

  private interstitialDue(): boolean {
    if (this.cinema.active) return false;
    return interstitialDue({
      lifetimeRuns: this.meta.lifetime.runs,
      runsSinceLast: this.runsSinceInterstitial,
      secondsSinceLast: (performance.now() - this.lastInterstitialMs) / 1000,
      watchedRewarded: this.doubleSouls === 'done',
    });
  }

  /** The cult's tribute goes into the bank. */
  private bankTribute(multiplier: number): void {
    const amount = this.meta.takeTribute(multiplier);
    this.tributeAd = 'none';
    if (amount > 0) {
      this.analytics.resource('source', 'souls', amount, 'tribute', multiplier > 1 ? 'cult_doubled' : 'cult');
      this.sound.secondWind();
    }
  }

  private reportAdResult(result: AdResult, placement: AdPlacement): void {
    if (result === 'completed') this.analytics.ad('rewarded', placement, this.ads.sdkName);
    else if (result === 'unavailable') this.analytics.ad('failed', placement, this.ads.sdkName);
  }

  private drawMutationScreen(): void {
    const picked = drawMutationSelect(this.ui, this.input, this.pendingMutations, this.monster.stats);
    if (picked < 0) return;

    const mutation = this.pendingMutations[picked];
    if (!mutation) return;

    this.monster.applyMutation(mutation, this.world);
    this.analytics.design(['mutation', 'pick', mutation.id]);
    this.pendingMutations = [];
    this.returnToMap();
  }

  /**
   * Whether the player appears to be on the on-screen stick rather than a keyboard.
   *
   * Same three-way logic `Input` already uses to decide whether a touch on the arena
   * steers: 'off' never counts, 'on' always does, 'auto' waits for an actual touch so
   * a mouse-and-keyboard player is never shown a hint for a key that isn't there
   * because their hardware happens to also have a touchscreen.
   */
  private touchActive(): boolean {
    if (this.cinema.active) return this.cinema.touchHud === true;
    const mode = this.meta.settings.touchControls;
    if (mode === 'off') return false;
    if (mode === 'auto') return this.input.touchDetected;
    return true;
  }

  /**
   * Small pause icon, top-right, on every between-stop screen.
   *
   * The map has no button of its own that leads back to the title screen — picking a
   * destination used to be the only thing the screen let you do. The market and the
   * altar already have their own "leave", but that only backs out to the map, not out
   * of the run, and a touch player has no Escape key to fall back on either. Reuses
   * the same "II" glyph the in-arena touch controls already use for pause, so it reads
   * as the same button appearing somewhere new rather than a second one to learn.
   */
  private drawPauseIcon(): void {
    const r = 18;
    const x = this.ui.width - r - 14;
    const y = r + 14;
    const zone = this.ui.hitZone({ x: x - r, y: y - r, w: r * 2, h: r * 2 });

    const ctx = this.ui.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = zone.hovered ? 'rgba(46,40,36,0.9)' : 'rgba(20,19,23,0.7)';
    ctx.fill();
    ctx.strokeStyle = zone.hovered ? PALETTE.gold : 'rgba(232,226,212,0.4)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    this.ui.text(t('touch.pause'), x, y, {
      size: 12,
      color: PALETTE.ink,
      align: 'center',
      baseline: 'middle',
      bold: true,
    });

    if (zone.clicked) {
      this.pauseReturnState = this.state;
      this.state = 'pause';
    }
  }

  private applyCursor(): void {
    const wanted =
      this.ui.hoveringInteractive
        ? 'pointer'
        : this.state === 'playing' || this.state === 'hordePlaying'
          ? 'crosshair'
          : 'default';
    if (this.renderer.canvas.style.cursor !== wanted) {
      this.renderer.canvas.style.cursor = wanted;
    }
  }

  // ---- reels mode ------------------------------------------------------------
  //
  // The public surface `src/reels/` drives. Kept here rather than reaching into
  // private state from outside: every one of these has to leave the run in a state
  // the rest of the game already knows how to be in.

  get canvas(): HTMLCanvasElement {
    return this.renderer.canvas;
  }

  setFixedViewport(viewport: FixedViewport | null): void {
    this.renderer.setFixedViewport(viewport);
  }

  setZoomScale(scale: number): void {
    this.renderer.zoomScale = scale;
  }

  /** The game's audio as a stream to record, or null before the first gesture. */
  captureAudio(): MediaStream | null {
    this.audio.unlock();
    return this.audio.captureStream();
  }

  /**
   * Drop straight into a fight: a fresh campaign run on `biome`, entered at the
   * first arena stop at `depth` (clamped; the last depth is the boss). Ignores the
   * checkpoint and the preferred start biome on purpose — a take should start where
   * it was asked to, not wherever the profile last left off.
   */
  startReelsScene(biome: 1 | 2 | 3, depth: number): void {
    this.resetRunState((Math.random() * 0xffffffff) >>> 0, false);
    this.generateBiome(biome, (biome - 1) * BIOME_ROOMS, TOTAL_DEPTHS);
    const wanted = clamp(Math.round(depth), 0, BIOME_ROOMS - 1);
    const nodeId = this.runMap.byDepth[wanted]?.find((id) => isArenaNode(this.runMap.nodes[id]!.kind));
    if (nodeId !== undefined) this.enterNode(nodeId);
  }

  startReelsHorde(level: number): void {
    this.beginHordeRun(level);
  }

  /** Whether there is a live monster for `reelsEvolve`/`reelsEmpower` to act on. */
  get inArena(): boolean {
    return this.currentPlan !== null && (this.state === 'playing' || this.state === 'hordePlaying');
  }

  /**
   * Grow the monster without stopping for drafts: `cards` random skill cards and
   * `mutations` random mutations, applied through their normal paths. Mutations are
   * the ones that matter on camera — they are what reshape the silhouette.
   */
  reelsEvolve(cards: number, mutations: number): void {
    if (!this.inArena) return;
    for (let i = 0; i < cards; i++) {
      const card = this.skillPool.draw(1, { taken: new Map(), stats: this.monster.stats, depth: this.roomIndex })[0];
      if (card) this.skillPool.acquire(card, this.monster.stats);
    }
    const offered = drawMutations(this.runRng, this.monster.mutations, this.monster.stats, mutations, this.contentGate);
    for (const mutation of offered) this.monster.applyMutation(mutation, this.world);
    this.monster.syncMaxHp(true);
  }

  /** Strong enough to wade through any room on camera — same numbers as `debugBuff`. */
  reelsEmpower(): void {
    if (this.inArena) this.debugBuff();
  }

  /**
   * The statistics question is still open: asked on the title screen once the first
   * run is over, and only in a build that has somewhere to send statistics. Asking
   * before anyone has played puts a privacy dialog in front of the game itself; after
   * a run the player knows what they would be helping with. Until then events are
   * held in memory (see `Consent`). Reels mode skips it — the take would open on a dialog.
   */
  private get needsConsent(): boolean {
    return (
      this.analytics.configured &&
      !this.meta.settings.analyticsAsked &&
      this.meta.lifetime.runs >= 1 &&
      !this.cinema.active
    );
  }

  /** Exposed for the boot screen. */
  get isRunning(): boolean {
    return this.running;
  }

  /**
   * Whether there is nowhere further back to go.
   *
   * Exposed for the Android hardware back button: everywhere else, "back" is already
   * ESC — pausing a run, closing a dropdown, leaving a submenu — but the title screen
   * is the one place with nothing behind it, where a back press should exit the app
   * instead. Its own lists and its "start over?" question are a step further in.
   */
  get atMainMenu(): boolean {
    return this.state === 'menu' && this.menuView.page === 'main' && !this.menuView.confirm;
  }

  /**
   * Drive a single frame by hand.
   *
   * `requestAnimationFrame` is paused whenever the document is hidden (background
   * tab, undisplayed embed), which makes the game impossible to smoke-test from a
   * console. This lets a dev harness advance time deterministically.
   */
  debugFrame(deltaMs: number): void {
    this.frame(this.lastFrameMs + deltaMs, true);
  }

  /** Dev: jump straight to a room in the active biome's map, ending the current one normally. */
  debugLoadRoom(depth: number): void {
    if (!this.runMap) return;
    const wanted = clamp(Math.round(depth), 0, BIOME_ROOMS - 1);
    // Depths hold several nodes; take the first that is actually a fight.
    const nodeId = this.runMap.byDepth[wanted]!.find((id) =>
      isArenaNode(this.runMap.nodes[id]!.kind),
    );
    if (nodeId === undefined) return;

    if (this.state === 'playing') this.tracker.endRoom(this.monster.healthFraction);
    this.enterNode(nodeId);
  }

  /**
   * Dev: jump straight to a biome's map, skipping the grind to reach it normally.
   *
   * Only ever called by hand from the console — there is nothing to "turn off"
   * beyond not calling it again, and nothing here is reachable outside a dev build
   * (see `main.ts`'s `window.samarkand` gate). Requires a run already in progress,
   * same as every other `debug*` helper.
   */
  debugSetBiome(biome: 1 | 2 | 3): void {
    if (!this.runMap) return;
    if (biome === 3) this.generateBiome(3, BIOME_ROOMS * 2, TOTAL_DEPTHS);
    else if (biome === 2) this.generateBiome(2, BIOME_ROOMS, TOTAL_DEPTHS);
    else this.generateBiome(1, 0, TOTAL_DEPTHS);
  }

  /** Dev: the analytics events recorded this session (dev builds without GameAnalytics keys). */
  debugAnalytics(): readonly string[] {
    return this.analytics instanceof RecordingAnalytics ? this.analytics.events : [];
  }

  /** Dev: bank souls, for exercising the lair without grinding runs. */
  debugGrantSouls(amount: number): number {
    this.meta.souls += amount;
    this.meta.save();
    return this.meta.souls;
  }

  /** Dev: what the profile currently allows into a run. */
  debugGateReport(): Record<string, unknown> {
    return {
      souls: Math.floor(this.meta.souls),
      unlocked: [...this.meta.unlocked],
      unlockedCount: this.meta.unlockedCount,
      unlockableCount: this.meta.unlockableCount,
    };
  }

  /** Dev: jump straight to the map screen. */
  debugOpenMap(): void {
    this.state = 'map';
  }

  /** Dev: start a run on an exact seed, for reproducing a reported layout. */
  debugBeginRun(seed?: number, daily = false): number {
    this.beginRun(seed ?? (daily ? dailySeed() : undefined), daily);
    return this.tracker.seed;
  }

  /** Dev: start a boss rush, optionally at a later stage with the levels it would have paid. */
  debugStartBossRush(stage = 0): void {
    this.beginBossRush(clamp(Math.round(stage), 0, BOSS_RUSH_STAGES.length - 1));
  }

  /** Dev: announce a Horde arena event now. */
  debugHordeEvent(kind?: HordeEventKind): void {
    if (this.hordeLevel !== null) this.hordeEvents.forceNext(kind);
  }

  /** Dev: open a Horde trophy choice now. */
  debugOfferTrophies(): boolean {
    return this.hordeLevel !== null && this.offerTrophies();
  }

  /**
   * Dev: jump straight into a Horde run, bypassing the menu and level-select —
   * the robust equivalent of clicking through for a mode with no map to click
   * pixel-coordinates on.
   */
  debugStartHorde(level = 1): void {
    this.beginHordeRun(level);
  }

  /**
   * Dev: wind the Horde clock forward, leaving `seconds` of it still to run. The
   * end itself is still reached through `checkHordeProgress` on a stepped frame,
   * so a test can score a survival without hand-stepping twelve minutes of waves.
   */
  debugSkipHordeClock(secondsLeft = 1): void {
    if (this.hordeLevel === null || this.hordeEndless) return;
    this.hordeElapsed = Math.max(this.hordeElapsed, this.hordeTargetSeconds - secondsLeft);
    // The waves come with the clock: wave size grows with the wave count, so a clock
    // wound forward on wave 1 would only ever show the opening trickle.
    this.hordeWaveNumber = Math.max(this.hordeWaveNumber, Math.floor(this.hordeElapsed / HORDE_WAVE_CONFIG.spawnIntervalSeconds));
  }

  /**
   * Dev: open the ladder up to `cleared` (-1 closes it) and pick `selected`, so a
   * test can play a high rung without winning its way up first.
   */
  debugSetAscension(cleared: number, selected = 0): { available: number; selected: number } {
    this.meta.ascensionCleared = Math.max(-1, Math.floor(cleared));
    this.meta.chooseAscension(selected);
    this.meta.save();
    return { available: this.meta.ascensionAvailable, selected: this.meta.selectedAscension };
  }

  /** Dev: open one of the menu screens that has no run behind it. */
  debugOpenScreen(screen: 'lifetime' | 'hordeMenu' | 'trials' | 'menu' | 'ascension' | 'bestiary'): void {
    this.lifetimeView.scroll = 0;
    Object.assign(this.menuView, newMenuView());
    Object.assign(this.bestiaryView, newBestiaryView());
    this.state = screen;
  }

  /** Dev: what the profile has earned, and where today's daily stands. */
  debugTrialReport(): Record<string, unknown> {
    return {
      earned: [...this.meta.achievements],
      earnedCount: this.meta.achievementCount,
      total: this.meta.achievementTotal,
      rewardedSouls: this.meta.achievementSouls,
      dailySeed: dailySeed(),
      today: this.meta.todaysDaily(),
      horde: {
        unlocked: this.meta.hordeLevelUnlocked,
        records: this.meta.hordeRecords,
        runs: this.meta.lifetime.hordeRuns,
        victories: this.meta.lifetime.hordeVictories,
        campaignVictories: this.meta.lifetime.victories,
        newRecord: this.hordeNewRecord,
      },
    };
  }

  /** Dev: enter the first unvisited stop of a given kind, wherever it is. */
  debugEnterKind(kind: string): boolean {
    if (!this.runMap) return false;
    const node = this.runMap.nodes.find(
      (n) => n.kind === kind && !this.visitedNodes.has(n.id),
    );
    if (!node) return false;
    this.enterNode(node.id);
    return true;
  }

  /**
   * Dev: hand the monster a behaviour as if a card had, so a synergy can be formed
   * on demand. The synergy itself forms on the next stepped frame, announced and
   * recorded the way a real pick's would be.
   */
  debugGrantBehavior(flag: BehaviorFlag): void {
    this.monster.stats.addBehavior(flag);
  }

  /** Dev: make the monster strong enough to reach late content for inspection. */
  debugBuff(): void {
    this.monster.stats.addModifier({ key: 'maxHp', flat: 5000, source: 'debug' });
    this.monster.stats.addModifier({ key: 'damage', mult: 12, source: 'debug' });
    this.monster.stats.addModifier({ key: 'moveSpeed', mult: 0.6, source: 'debug' });
    this.monster.syncMaxHp(true);
  }

  /** Dev: fire one catalogue entry by name, for tuning and leak-hunting. */
  debugPlaySound(name: string): boolean {
    const bank = this.sound as unknown as Record<string, unknown>;
    const fn = bank[name];
    if (typeof fn !== 'function') return false;

    const here = { x: this.camera.x, y: this.camera.y };
    // Arguments differ per sound; pass a placement plus a mid-range scalar and let
    // the extras be ignored by the ones that take fewer parameters.
    (fn as (...args: unknown[]) => void).call(this.sound, here, 0.5);
    return true;
  }

  /** Dev: put on a specific temporary form by id. */
  debugGrantBoon(id: string): boolean {
    const def = getBoon(id);
    if (!def || !this.world) return false;
    this.monster.grantBoon(def, this.world);
    return true;
  }

  /** Dev: force the evolution screen with a fresh set of offers. */
  debugOfferMutations(): void {
    this.pendingMutations = drawMutations(
      this.runRng,
      this.monster.mutations,
      this.monster.stats,
      3,
      this.contentGate,
    );
    if (this.pendingMutations.length > 0) this.state = 'mutation';
  }

  /** Closest living human regardless of line of sight — debug harness only. */
  private debugNearestEnemy(): { x: number; y: number; id: string } | null {
    if (!this.world) return null;
    let best: { x: number; y: number; id: string } | null = null;
    let bestD = Infinity;
    for (const human of this.world.humans) {
      if (!human.alive) continue;
      const d = Math.hypot(human.x - this.monster.x, human.y - this.monster.y);
      if (d < bestD) {
        bestD = d;
        best = { x: Math.round(human.x), y: Math.round(human.y), id: human.archetype.id };
      }
    }
    return best;
  }

  /** Read-only view of the machine state, for debugging. */
  debugSnapshot(): Record<string, unknown> {
    return {
      state: this.state,
      frameErrors: this.frameErrors,
      lastFrameError: this.lastFrameError.split('\n')[0],
      seed: this.tracker ? this.tracker.seed : 0,
      daily: this.isDailyRun,
      room: this.roomIndex,
      ascension: this.ascension.level,
      synergies: this.monster ? this.monster.synergies.list.map((s) => s.id) : [],
      synergiesFormed: this.tracker ? [...this.tracker.synergiesFormed] : [],
      enemiesMet: this.tracker ? [...this.tracker.enemiesMet] : [],
      hordeLevel: this.hordeLevel,
      hordeElapsed: Number(this.hordeElapsed.toFixed(1)),
      hordeTargetSeconds: this.hordeTargetSeconds,
      hordeWaveNumber: this.hordeWaveNumber,
      hordeEvent: this.hordeEvents.active,
      hordeEventLog: this.hordeEvents.log,
      convoyCarts: this.hordeEvents.convoyCarts.length,
      hordeChampions: this.hordeChampions.filter((h) => h.alive).length,
      bossRushStage: this.bossRushStage,
      bossRushDefeated: this.bossRushDefeated,
      humansAlive: this.world ? this.world.livingHumans : 0,
      humansTotal: this.humansAtRoomStart,
      hp: this.monster ? Math.round(this.monster.hp) : 0,
      maxHp: this.monster ? Math.round(this.monster.maxHp) : 0,
      souls: this.monster ? Math.floor(this.monster.souls) : 0,
      kills: this.tracker ? this.tracker.totalKills : 0,
      damage: this.tracker ? Math.round(this.tracker.totalDamageDealt) : 0,
      elapsed: this.tracker ? Number(this.tracker.elapsed.toFixed(1)) : 0,
      projectiles: this.world ? this.world.projectiles.length : 0,
      particles: this.world ? this.world.particles.activeCount : 0,
      x: this.monster ? Math.round(this.monster.x) : 0,
      y: this.monster ? Math.round(this.monster.y) : 0,
      bounds: this.world ? this.world.bounds : null,
      exit: this.currentPlan?.exit ?? null,
      cleared: this.exitReady,
      buildings: this.world ? this.world.buildings.filter((b) => b.alive).length : 0,
      attacksFired: this.tracker ? this.tracker.attacksFired : 0,
      shotsFired: this.tracker ? this.tracker.projectilesFired : 0,
      shotsHit: this.tracker ? this.tracker.projectilesHit : 0,
      hasTarget: this.monster ? this.monster.target !== null : false,
      boons: this.monster
        ? this.monster.activeBoons.map((b) => ({
            id: b.def.id,
            left: Number(b.remaining.toFixed(1)),
          }))
        : [],
      audio: this.audio.debugInfo(),
      node: this.currentNodeId !== null ? this.runMap.nodes[this.currentNodeId]!.kind : null,
      options: this.runMap
        ? reachableFrom(this.runMap, this.currentNodeId)
            .filter((n) => !this.visitedNodes.has(n.id))
            .map((n) => ({ id: n.id, kind: n.kind, lane: n.lane }))
        : [],
      curses: this.monster ? [...this.monster.curses] : [],
      marketOffers: this.marketOffers.map((o) => ({ kind: o.kind, price: o.price, sold: o.sold })),
      relics: this.world
        ? this.world.pickups
            .filter((p) => p.kind === 'boon')
            .map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), boon: p.boon?.id ?? '?' }))
        : [],
      level: this.monster ? this.monster.level : 0,
      pendingLevels: this.monster ? this.monster.pendingLevels : 0,
      xp: this.monster ? `${Math.floor(this.monster.xpIntoLevel)}/${this.monster.xpForNextLevel}` : '',
      nearestEnemy: this.debugNearestEnemy(),
      shotOutcomes: this.world ? { ...this.world.shotOutcomes } : null,
      // Deliberately cheap: the autoplay harness reads this every tick, and a
      // line-of-sight test per survivor against every wall made a run take minutes.
      survivors: this.world
        ? this.world.humans
            .filter((h) => h.alive)
            .slice(0, 12)
            .map((h) => ({
              id: h.archetype.id,
              x: Math.round(h.x),
              y: Math.round(h.y),
              hp: Math.round(h.hp),
              d: Math.round(Math.hypot(h.x - this.monster.x, h.y - this.monster.y)),
            }))
        : [],
    };
  }
}

/** Utility kept here so the game module owns all clamping of run-level values. */
export function clampFraction(value: number): number {
  return clamp(value, 0, 1);
}
