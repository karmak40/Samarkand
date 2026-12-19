// Written by tools/music/loops.py together with the files it names. Do not edit by hand.
import menu from './menu.mp3?url';
import calm from './calm.mp3?url';
import fight from './fight.mp3?url';
import boss from './boss.mp3?url';

export type MusicTrackId = 'menu' | 'calm' | 'fight' | 'boss';

/** Seconds: where the loop starts in the file, and how long it is. */
export const MUSIC_TRACKS: Record<MusicTrackId, { url: string; lead: number; loop: number }> = {
  menu: { url: menu, lead: 0.4, loop: 63.9984375 },
  calm: { url: calm, lead: 0.4, loop: 64.00190625 },
  fight: { url: fight, lead: 0.4, loop: 64.00190625 },
  boss: { url: boss, lead: 0.4, loop: 59.09953125 },
};
