// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dailyKey, dailySeed } from '../../src/progression/daily';

/** Netlify Blobs, as an in-memory map: the handler is what is under test, not the store. */
const blobs = new Map<string, unknown>();
vi.mock('@netlify/blobs', () => ({
  getStore: () => ({
    get: (key: string) => Promise.resolve(blobs.get(key) ?? null),
    setJSON: (key: string, value: unknown) => {
      blobs.set(key, JSON.parse(JSON.stringify(value)));
      return Promise.resolve();
    },
  }),
}));

const { default: handler } = await import('./daily-board.mts');

const day = dailyKey();
const run = (player: string, rooms: number) => ({
  day,
  seed: dailySeed(day),
  player,
  rooms,
  kills: rooms * 30,
  seconds: 120 + rooms * 60,
  victory: false,
  species: 'spawn',
});
const post = (body: unknown) =>
  handler(new Request('https://x/api/daily', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));

beforeEach(() => blobs.clear());

describe('the daily board function', () => {
  it('stores a run and ranks the board', async () => {
    const first = await post(run('aaaaaaaaaaaa0001', 5));
    expect(first.status).toBe(200);
    await post(run('bbbbbbbbbbbb0002', 9));
    const res = await handler(new Request(`https://x/api/daily?day=${day}&player=aaaaaaaaaaaa0001`));
    const body = (await res.json()) as { total: number; rank: number; entries: { rooms: number; you?: boolean }[] };
    expect(body.total).toBe(2);
    expect(body.rank).toBe(2);
    expect(body.entries.map((e) => e.rooms)).toEqual([9, 5]);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('turns away an impossible run without storing it', async () => {
    const res = await post({ ...run('cccccccccccc0003', 30), seconds: 30 });
    expect(res.status).toBe(422);
    expect(blobs.size).toBe(0);
  });

  it('answers the CORS preflight', async () => {
    const res = await handler(new Request('https://x/api/daily', { method: 'OPTIONS' }));
    expect(res.status).toBe(204);
  });
});
