/**
 * Drawing between simulation steps.
 *
 * The arena advances in fixed 1/60 s steps and a display refreshes whenever it likes.
 * Drawn as-is, a 144 Hz screen shows the same positions two or three frames running and
 * then a jump, and the slow motion of a boss kill — a handful of steps a second — is a
 * slideshow on any screen. So everything that moves remembers where the current step
 * started, and is drawn somewhere along the way from there to where it is now.
 *
 * The picture therefore trails the simulation by up to one step (under 17 ms). Nothing
 * is predicted: guessing forward would show monsters inside walls and then pull them out.
 *
 * Only drawing uses any of this. The simulation must never read a drawn position, or
 * the same seed would play differently on different displays.
 */

/**
 * Moves longer than this in one step are cuts, not motion: a leap landing, a new room.
 * Well above the fastest real mover — a dash covers about 14 units a step.
 */
export const MAX_STEP_TRAVEL = 64;

export interface Moving {
  readonly x: number;
  readonly y: number;
  /** Position when the current step began. NaN for something that hasn't lived through one. */
  readonly stepFromX: number;
  readonly stepFromY: number;
}

/**
 * How much of the last step is still ahead of the picture, 0 to 1.
 *
 * @param accumulator simulation time owed but not yet stepped, in seconds
 */
export function stepRemainder(accumulator: number, step: number): number {
  return 1 - Math.min(1, Math.max(0, accumulator / step));
}

/** Offset from where something is to where it should be drawn. */
export function drawOffset(moving: Moving, remainder: number): { x: number; y: number } {
  const dx = moving.stepFromX - moving.x;
  const dy = moving.stepFromY - moving.y;
  // Written so that NaN — never stepped — falls out here as well.
  if (!(dx * dx + dy * dy <= MAX_STEP_TRAVEL * MAX_STEP_TRAVEL)) return { x: 0, y: 0 };
  return { x: dx * remainder, y: dy * remainder };
}
