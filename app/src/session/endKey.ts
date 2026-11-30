/** A second E within this many milliseconds of the first ends the session. */
export const END_KEY_WINDOW_MS = 4000;

/**
 * What a press of the E key does in the room. One stray key must not end an interview, so the first
 * press only arms the end (the page focuses the End button and says to press E again).
 */
export function endKeyAction(a: { now: number; armedAt: number | undefined; disabled: boolean }): "ignore" | "arm" | "end" {
  if (a.disabled) return "ignore";
  if (a.armedAt !== undefined && a.now - a.armedAt <= END_KEY_WINDOW_MS) return "end";
  return "arm";
}
