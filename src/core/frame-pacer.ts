/** Refresh intervals remembered. Half a second or so: long enough to be steady, short
 * enough to follow a phone that changes its refresh rate mid-game. */
const WINDOW = 48;
/** Refreshes seen before the display's rate is trusted. */
const WARM_UP = 12;
/** Longer gaps are a hidden tab or a stall, not a refresh rate. */
const LONGEST_REFRESH_MS = 60;
/** How far short of a whole multiple still counts as one, e.g. a "120 Hz" panel at 119. */
const SLACK = 0.15;

/**
 * Decides which display refreshes to draw on when the frame rate is capped.
 *
 * A display only offers whole refreshes, so a cap can only mean "every one", "every
 * second one" and so on. Comparing elapsed time with 1000/cap got that wrong wherever
 * the rates don't divide: a 90 Hz phone capped at 60 found each next refresh 11 ms away,
 * too early, took the one after, and ran at 45.
 *
 * So the cap picks the longest even rhythm that does not fall *below* it: 60 on 60 or
 * 120 Hz, 90 on 90 Hz, 72 on 144 Hz. Alternating one and two refreshes would average
 * exactly 60 on a 90 Hz panel, and look worse than either.
 */
export class FramePacer {
  private readonly intervals: number[] = [];
  private cursor = 0;
  private lastRefresh = Number.NaN;
  private lastDrawn = Number.NEGATIVE_INFINITY;

  /** Call on every display refresh. Returns whether to draw on this one; cap 0 is no cap. */
  shouldDraw(nowMs: number, cap: number): boolean {
    this.record(nowMs - this.lastRefresh);
    this.lastRefresh = nowMs;

    if (cap > 0 && this.intervals.length >= WARM_UP) {
      const refresh = this.refreshMs();
      const every = Math.max(1, Math.floor(1000 / refresh / cap + SLACK));
      // Half a refresh of tolerance absorbs the jitter in when a display actually fires.
      const elapsed = nowMs - this.lastDrawn;
      if (every > 1 && elapsed >= 0 && elapsed < (every - 0.5) * refresh) return false;
    }

    this.lastDrawn = nowMs;
    return true;
  }

  private record(interval: number): void {
    if (!(interval > 1 && interval < LONGEST_REFRESH_MS)) return;
    this.intervals[this.cursor] = interval;
    this.cursor = (this.cursor + 1) % WINDOW;
  }

  /**
   * The display's own interval, from the quick end of what was seen.
   *
   * A frame that takes too long to draw shows up as two or three refreshes merged into
   * one, so an average would mistake a slow game for a slow display. Skipped refreshes
   * cost nothing and always arrive on time.
   */
  private refreshMs(): number {
    const sorted = [...this.intervals].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 4)]!;
  }
}
