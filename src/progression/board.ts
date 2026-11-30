import { dailyKey, dailySeed } from './daily';

/**
 * The daily hunt's global leaderboard — the rules both ends agree on.
 *
 * Shared by the game (which submits and draws) and the Netlify function
 * (`netlify/functions/daily-board.mts`, which stores and ranks), so a score is
 * judged by the same code that produced it. Nothing here touches the network.
 *
 * What goes up is deliberately little: a random install id the game made up (no
 * account, no device identifier), and the run's numbers. Nobody types a name — the
 * board shows one the server derives from that id, out of a fixed vocabulary, so
 * there is no free text to moderate and nothing personal to leak. A player who
 * never presses "submit" never appears.
 *
 * It is a board for a game with no server-side simulation, so it is honest rather
 * than secure: the server rejects what can't have happened (a room count past the
 * end, a thousand kills in a minute, the wrong day's seed) but cannot replay a run.
 */

export interface BoardSubmission {
  day: string;
  seed: number;
  player: string;
  rooms: number;
  kills: number;
  seconds: number;
  victory: boolean;
  species: string;
}

export interface BoardEntry {
  name: string;
  rooms: number;
  kills: number;
  seconds: number;
  victory: boolean;
  species: string;
  score: number;
  /** Set only on the requesting player's own row. */
  you?: boolean;
}

export interface BoardResponse {
  day: string;
  total: number;
  entries: BoardEntry[];
  /** The requesting player's rank (1-based) if they are on the board at all. */
  rank: number | null;
}

/** Rooms in a full campaign — the most a daily can clear. */
export const MAX_ROOMS = 36;
/** Shown on the board; the rest still count towards `total`. */
export const BOARD_SIZE = 50;

/**
 * One number to rank by. A victory beats any defeat; then rooms cleared; then
 * kills; a faster run breaks a tie last.
 */
export function boardScore(s: Pick<BoardSubmission, 'victory' | 'rooms' | 'kills' | 'seconds'>): number {
  return (s.victory ? 1e9 : 0) + s.rooms * 1e6 + Math.min(s.kills, 9999) * 100 + Math.max(0, 99 - Math.floor(s.seconds / 120));
}

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** The days a submission may be for: today, or yesterday for a run that crossed midnight. */
export function acceptedDays(nowMs: number): string[] {
  return [dailyKey(nowMs), dailyKey(nowMs - 86_400_000)];
}

/**
 * Check a submission, or say why not. Everything a client could send wrong by
 * accident or on purpose that the numbers alone can expose.
 */
export function validateSubmission(raw: unknown, nowMs: number): BoardSubmission | string {
  if (!raw || typeof raw !== 'object') return 'not an object';
  const s = raw as Partial<BoardSubmission>;
  if (typeof s.day !== 'string' || !acceptedDays(nowMs).includes(s.day)) return 'wrong day';
  if (s.seed !== dailySeed(s.day)) return 'wrong seed';
  if (typeof s.player !== 'string' || !/^[a-z0-9]{12,40}$/.test(s.player)) return 'bad player';
  if (!isInt(s.rooms, 0, MAX_ROOMS)) return 'bad rooms';
  if (!isInt(s.kills, 0, 20000)) return 'bad kills';
  if (!isInt(s.seconds, 5, 6 * 3600)) return 'bad time';
  if (typeof s.victory !== 'boolean') return 'bad outcome';
  if (s.victory && s.rooms < MAX_ROOMS - 12) return 'impossible victory';
  // A settlement takes a few seconds at the very least, and nobody kills twenty a second.
  if (s.rooms * 4 > s.seconds) return 'too fast';
  if (s.kills > s.seconds * 20) return 'too many kills';
  if (typeof s.species !== 'string' || !/^[a-z-]{1,24}$/.test(s.species)) return 'bad species';
  return {
    day: s.day,
    seed: s.seed,
    player: s.player,
    rooms: s.rooms,
    kills: s.kills,
    seconds: s.seconds,
    victory: s.victory,
    species: s.species,
  };
}

const ADJECTIVES = [
  'Ashen', 'Blind', 'Crimson', 'Dread', 'Feral', 'Gaunt', 'Grim', 'Hollow', 'Hungry', 'Iron',
  'Lean', 'Mire', 'Pale', 'Restless', 'Rotten', 'Silent', 'Sly', 'Tusked', 'Vile', 'Wretched',
];
const NOUNS = [
  'Maw', 'Fang', 'Wyrm', 'Ghoul', 'Shade', 'Hound', 'Horror', 'Crawler', 'Leech', 'Spawn',
  'Gorger', 'Husk', 'Stalker', 'Brute', 'Wraith', 'Moth', 'Tick', 'Lurker', 'Beast', 'Thing',
];

/** The name a player id is shown under: same id, same name, on every device and day. */
export function playerName(player: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < player.length; i++) {
    h ^= player.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const adj = ADJECTIVES[h % ADJECTIVES.length]!;
  const noun = NOUNS[Math.floor(h / ADJECTIVES.length) % NOUNS.length]!;
  const tag = Math.floor(h / (ADJECTIVES.length * NOUNS.length)) % 1000;
  return `${adj} ${noun} ${`${tag}`.padStart(3, '0')}`;
}

/** A day's board as stored: each player's best run, keyed by player id. */
export type StoredBoard = Record<string, BoardSubmission & { score: number }>;

/** Fold a submission in: a player keeps only their best run of the day. Returns whether it improved. */
export function recordSubmission(board: StoredBoard, s: BoardSubmission): boolean {
  const score = boardScore(s);
  const previous = board[s.player];
  if (previous && previous.score >= score) return false;
  board[s.player] = { ...s, score };
  return true;
}

/** The ranked view of a stored board, as one player sees it. */
export function rankBoard(day: string, board: StoredBoard, viewer: string | null): BoardResponse {
  const sorted = Object.entries(board).sort(([, a], [, b]) => b.score - a.score);
  const index = viewer ? sorted.findIndex(([id]) => id === viewer) : -1;
  const toEntry = ([id, e]: [string, BoardSubmission & { score: number }]): BoardEntry => ({
    name: playerName(id),
    rooms: e.rooms,
    kills: e.kills,
    seconds: e.seconds,
    victory: e.victory,
    species: e.species,
    score: e.score,
    ...(id === viewer ? { you: true } : {}),
  });
  return {
    day,
    total: sorted.length,
    entries: sorted.slice(0, BOARD_SIZE).map(toEntry),
    rank: index >= 0 ? index + 1 : null,
  };
}
