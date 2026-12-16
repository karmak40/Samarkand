import { getStore } from '@netlify/blobs';
import {
  acceptedDays,
  type BoardResponse,
  isBoardKey,
  rankBoard,
  recordSubmission,
  type StoredBoard,
  validateSubmission,
} from '../../src/progression/board';

/**
 * The daily hunt's leaderboard: `GET /api/daily?day=…&player=…` reads a day,
 * `POST /api/daily` submits a run. The endless Horde's weekly boards live here too,
 * under week keys (`?day=w2915`) — see `progression/board.ts`. The rules live in `src/progression/board.ts`,
 * shared with the game; this is only storage and HTTP.
 *
 * One Netlify Blobs entry per day holding every player's best run. Two submissions
 * landing in the same instant can race and one can be lost — at the scale of one
 * game's daily board that costs a player one resubmission, which is a better trade
 * than a database for a list of fifty names.
 *
 * Open to any origin: the phone builds call it from `capacitor://localhost` and
 * `https://localhost`, and it holds nothing a cookie could steal.
 */
const HEADERS = {
  'content-type': 'application/json',
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'cache-control': 'no-store',
};

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: HEADERS });

async function readBoard(day: string): Promise<StoredBoard> {
  const store = getStore({ name: 'daily-board', consistency: 'strong' });
  return ((await store.get(day, { type: 'json' })) as StoredBoard | null) ?? {};
}

export default async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEADERS });
  const now = Date.now();

  if (req.method === 'GET') {
    const url = new URL(req.url);
    const day = url.searchParams.get('day') ?? acceptedDays(now)[0]!;
    if (!isBoardKey(day)) return json({ error: 'bad day' }, 400);
    const player = url.searchParams.get('player');
    const board = await readBoard(day);
    const response: BoardResponse = rankBoard(day, board, player);
    return json(response);
  }

  if (req.method === 'POST') {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return json({ error: 'bad json' }, 400);
    }
    const submission = validateSubmission(body, now);
    if (typeof submission === 'string') return json({ error: submission }, 422);

    const store = getStore({ name: 'daily-board', consistency: 'strong' });
    const board = await readBoard(submission.day);
    if (recordSubmission(board, submission)) await store.setJSON(submission.day, board);
    return json(rankBoard(submission.day, board, submission.player));
  }

  return json({ error: 'method not allowed' }, 405);
};

export const config = { path: '/api/daily' };
