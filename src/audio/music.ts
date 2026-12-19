import { clamp } from '../core/math';
import { type AudioEngine } from './engine';
import { MUSIC_TRACKS, type MusicTrackId } from './music/tracks';

/** What should be playing, decided by the game once a frame. */
export type MusicScene =
  /** Out of a run: the menu, the lair, the results. */
  | 'menu'
  /** In a run but not in a fight: the map and the stops between rooms. */
  | 'road'
  | 'fight'
  | 'boss'
  /** An ad is on screen, or anything else with a soundtrack of its own. */
  | 'silence';

export interface MusicMix {
  scene: MusicScene;
  /** 0..1 — how hot the fight is (enemies alive, recent damage). */
  tension: number;
  /** 0..1 — how close to death the monster is. */
  danger: number;
  /** The fight is frozen behind a window: step back, keep playing. */
  held: boolean;
}

type Levels = Record<MusicTrackId, number>;

/** How loud a held mix stays. */
const HELD_LEVEL = 0.45;

/** The drums never leave a fight entirely, however few defenders are left. */
const FIGHT_FLOOR = 0.45;

/**
 * The level of every track for a mix. Pure, so the rules can be tested without a
 * sound card.
 *
 * `calm` and `fight` are two halves of one piece, cut so that both at full level are
 * the whole of it: the road has the melody alone and a fight brings the drums in over
 * it, without a change of track.
 */
export function musicLevels(mix: MusicMix): Levels {
  const levels: Levels = { menu: 0, calm: 0, fight: 0, boss: 0 };
  const held = mix.held ? HELD_LEVEL : 1;
  const tension = clamp(mix.tension, 0, 1);

  switch (mix.scene) {
    case 'menu':
      levels.menu = 1;
      break;
    case 'road':
      levels.calm = 0.8 * held;
      break;
    case 'fight':
      levels.calm = held;
      // A cleared room reports almost no tension: the drums stop, the melody stays.
      levels.fight = tension < 0.06 ? 0 : (FIGHT_FLOOR + (1 - FIGHT_FLOOR) * tension) * held;
      break;
    case 'boss':
      levels.boss = held;
      break;
    case 'silence':
      break;
  }
  return levels;
}

/** Tracks that only make sense together: loaded, started and dropped as one. */
const GROUPS: readonly (readonly MusicTrackId[])[] = [['menu'], ['calm', 'fight'], ['boss']];

/** Seconds a silent group keeps its decoded sound before the memory is given back. */
const DROP_AFTER = 25;

/** Seconds before a failed download is tried again. */
const RETRY_AFTER = 20;

/** Music is decoded at this rate: a third less memory than 48 kHz, and the files hold no more. */
const DECODE_RATE = 32000;

interface Group {
  readonly ids: readonly MusicTrackId[];
  state: 'idle' | 'loading' | 'playing';
  /** Context time from which the group may be fetched again, after a failure. */
  retryAt: number;
  /** Context time the group was last meant to be heard. */
  wantedAt: number;
  sources: AudioBufferSourceNode[];
  gains: Partial<Record<MusicTrackId, GainNode>>;
}

/**
 * The score: recorded loops, mixed by what is happening.
 *
 * The files are fetched only once a scene needs them, after the first gesture, so the
 * game itself starts as fast as it did without them; a file that won't load costs the
 * music and nothing else. How they are made is in `tools/music/README.md`.
 *
 * Everything is ramped, never stepped, so the mix breathes instead of clicking.
 */
export class Music {
  private started = false;
  private heart: GainNode | null = null;
  private readonly groups: Group[] = GROUPS.map((ids) => ({
    ids,
    state: 'idle',
    retryAt: 0,
    wantedAt: 0,
    sources: [],
    gains: {},
  }));

  constructor(private readonly engine: AudioEngine) {}

  /** Build the graph. Safe to call on every gesture; only the first call does work. */
  start(): void {
    const ctx = this.engine.context;
    const bus = this.engine.busNode('music');
    if (this.started || !ctx || !bus) return;
    this.started = true;
    this.heart = this.buildHeartbeat(ctx, bus);
  }

  /** Follow the game. Called once a frame. */
  update(mix: MusicMix): void {
    const ctx = this.engine.context;
    if (!ctx || !this.started) return;

    const now = ctx.currentTime;
    const levels = musicLevels(mix);

    for (const group of this.groups) {
      const wanted = group.ids.some((id) => levels[id] > 0);
      if (wanted) {
        group.wantedAt = now;
        if (group.state === 'idle' && now >= group.retryAt) void this.load(group, ctx);
      } else if (group.state === 'playing' && now - group.wantedAt > DROP_AFTER) {
        this.drop(group);
      }

      for (const id of group.ids) {
        const level = levels[id];
        // Quicker in than out: a fight or a boss announces itself, and then lets go slowly.
        // An ad gets no tail at all.
        const glide = mix.scene === 'silence' ? 0.08 : level > 0 ? 0.5 : 0.9;
        group.gains[id]?.gain.setTargetAtTime(level, now, glide);
      }
    }

    const beating = (mix.scene === 'fight' || mix.scene === 'boss') && !mix.held;
    this.heart?.gain.setTargetAtTime(beating ? clamp(mix.danger, 0, 1) : 0, now, 0.4);
  }

  /** What is loaded and how loud, for the debug harness and the tests. */
  debugInfo(): { playing: MusicTrackId[]; levels: Partial<Levels> } {
    const playing: MusicTrackId[] = [];
    const levels: Partial<Levels> = {};
    for (const group of this.groups) {
      if (group.state === 'playing') playing.push(...group.ids);
      for (const id of group.ids) {
        const gain = group.gains[id];
        if (gain) levels[id] = Number(gain.gain.value.toFixed(3));
      }
    }
    return { playing, levels };
  }

  private async load(group: Group, ctx: AudioContext): Promise<void> {
    group.state = 'loading';
    try {
      const buffers = await Promise.all(
        group.ids.map(async (id) => {
          const response = await fetch(MUSIC_TRACKS[id].url);
          if (!response.ok) throw new Error(`music ${id}: ${response.status}`);
          return decode(ctx, await response.arrayBuffer());
        }),
      );
      const bus = this.engine.busNode('music');
      if (!bus || this.engine.context !== ctx) throw new Error('audio is gone');

      // One start time for the whole group is what keeps its layers in step.
      const at = ctx.currentTime + 0.05;
      group.ids.forEach((id, i) => {
        const { lead, loop } = MUSIC_TRACKS[id];
        const gain = ctx.createGain();
        gain.gain.value = 0;
        gain.connect(bus);

        const source = ctx.createBufferSource();
        source.buffer = buffers[i]!;
        source.loop = true;
        // The file carries a little of the loop on either side of itself. A decoder may
        // shift the sound by the codec's delay — by how much differs between browsers —
        // and with that margin a window of the right length is seamless wherever it lands.
        source.loopStart = lead;
        source.loopEnd = lead + loop;
        source.connect(gain);
        source.start(at, lead);

        group.gains[id] = gain;
        group.sources.push(source);
      });
      group.wantedAt = ctx.currentTime;
      group.state = 'playing';
    } catch {
      // Music is a nicety; a failed download must never stop the game.
      group.state = 'idle';
      group.retryAt = ctx.currentTime + RETRY_AFTER;
    }
  }

  private drop(group: Group): void {
    for (const source of group.sources) {
      source.stop();
      source.disconnect();
    }
    for (const gain of Object.values(group.gains)) gain.disconnect();
    group.sources = [];
    group.gains = {};
    group.state = 'idle';
  }

  /**
   * The heartbeat near death. Synthesised, like every other sound effect: it is a
   * warning that follows the health bar, not a part of the score.
   */
  private buildHeartbeat(ctx: AudioContext, bus: GainNode): GainNode {
    const level = ctx.createGain();
    level.gain.value = 0;
    level.connect(bus);

    // An LFO on an inner gain turns a steady tone into a slow thump.
    const thump = ctx.createGain();
    thump.gain.value = 0.16;
    thump.connect(level);

    const tone = ctx.createOscillator();
    tone.type = 'sine';
    tone.frequency.value = 54;
    tone.connect(thump);
    tone.start();

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 1.35;
    const depth = ctx.createGain();
    depth.gain.value = 0.16;
    lfo.connect(depth);
    depth.connect(thump.gain);
    lfo.start();
    return level;
  }
}

/** Decode at `DECODE_RATE` where the browser allows it, at the context's own rate otherwise. */
async function decode(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  try {
    // Decoding detaches its input, so the first attempt gets a copy.
    return await new OfflineAudioContext(2, 1, DECODE_RATE).decodeAudioData(data.slice(0));
  } catch {
    return ctx.decodeAudioData(data);
  }
}
