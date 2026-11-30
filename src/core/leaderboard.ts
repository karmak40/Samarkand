import { Capacitor } from '@capacitor/core';
import type { BoardResponse, BoardSubmission } from '../progression/board';
import { mirrorDurable } from './durable';

/**
 * Talking to the daily leaderboard (`netlify/functions/daily-board.mts`).
 *
 * Where it lives: `VITE_LEADERBOARD_URL` when the build names one — the phone
 * builds must, since their page is served from the app itself — or the page's own
 * origin on the web, where the function is deployed next to the game. A native
 * build without the variable has no board at all and never shows one.
 *
 * Every call is bounded by a timeout and resolves to null on any failure: a board
 * that can't be reached is a board that says so, never a stuck screen.
 */

const PLAYER_KEY = 'samarkand.player';
const TIMEOUT_MS = 8000;

function endpoint(): string | null {
  const configured = import.meta.env.VITE_LEADERBOARD_URL;
  if (configured) return `${configured.replace(/\/$/, '')}/api/daily`;
  return Capacitor.isNativePlatform() ? null : '/api/daily';
}

export function leaderboardAvailable(): boolean {
  return endpoint() !== null;
}

/**
 * The random id this install submits under. Made up here, on first use, from
 * nothing about the device — and only ever sent if the player submits a run.
 */
export function playerId(): string {
  try {
    const existing = localStorage.getItem(PLAYER_KEY);
    if (existing && /^[a-z0-9]{12,40}$/.test(existing)) return existing;
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    const id = [...bytes].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 24);
    localStorage.setItem(PLAYER_KEY, id);
    mirrorDurable(PLAYER_KEY, id);
    return id;
  } catch {
    return 'anonymous0000';
  }
}

async function call(url: string, init?: RequestInit): Promise<BoardResponse | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (!response.ok) return null;
    const data = (await response.json()) as BoardResponse;
    return data && Array.isArray(data.entries) ? data : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export function fetchBoard(day: string): Promise<BoardResponse | null> {
  const base = endpoint();
  if (base === null) return Promise.resolve(null);
  return call(`${base}?day=${encodeURIComponent(day)}&player=${encodeURIComponent(playerId())}`);
}

export function submitRun(run: Omit<BoardSubmission, 'player'>): Promise<BoardResponse | null> {
  const base = endpoint();
  if (base === null) return Promise.resolve(null);
  return call(base, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...run, player: playerId() }),
  });
}
