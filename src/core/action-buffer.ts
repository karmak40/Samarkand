/**
 * Presses waiting for the simulation to act on them.
 *
 * `Input` clears its presses at the end of every *rendered* frame, while the arena
 * advances in fixed steps. The two rarely line up: a 144 Hz display draws frames that
 * contain no step at all, a 30 FPS one fits two steps into a frame, and hit-stop skips
 * steps outright. Reading `Input` from inside a step therefore lost presses in the first
 * and last case and spent them twice in the second.
 *
 * A press is put here by the frame and stays until a step takes it — once.
 *
 * It also keeps for `window` seconds after a step first looked at it and could not use
 * it, so a dash asked for a moment before the charge lands still comes out. That clock
 * deliberately does not start until somebody has looked: a press made during hit-stop,
 * or in the slow motion of a boss kill, must not expire before anything could answer it.
 */
export class ActionBuffer<A extends string = string> {
  private readonly waiting = new Map<A, { left: number; seen: boolean }>();

  constructor(private readonly window: number) {}

  press(action: A): void {
    this.waiting.set(action, { left: this.window, seen: false });
  }

  /** Is this press waiting? Asking starts its clock, so only ask when it could be used. */
  wants(action: A): boolean {
    const entry = this.waiting.get(action);
    if (!entry) return false;
    entry.seen = true;
    return true;
  }

  /** The press has been acted on. */
  take(action: A): void {
    this.waiting.delete(action);
  }

  /** Advance by real seconds, once per step and after that step has had its look. */
  age(seconds: number): void {
    for (const [action, entry] of this.waiting) {
      if (!entry.seen) continue;
      entry.left -= seconds;
      if (entry.left <= 0) this.waiting.delete(action);
    }
  }

  /** Forget everything — a press must not outlive the fight it was made in. */
  clear(): void {
    this.waiting.clear();
  }
}
