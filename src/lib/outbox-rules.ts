/**
 * Rules of the counter's offline queue, kept apart from the browser's storage
 * so they can be tested (23.12).
 */

/**
 * A refusal that will pass by itself (the database was busy): the line waits
 * and is sent again. Anything else — a closed stocktake, a frozen item — needs
 * a person: the line stays on the phone and the counter is told.
 */
export function isTemporary(message: string): boolean {
  return /timeout|timed out|too many|connection|temporar|unavailable|deadlock|gateway/i.test(
    message,
  );
}

export type LineKey = { sig: string; key: string };

/**
 * The key of a line being saved. Pressing Next again after "could not save"
 * must send the same key — the first try may have arrived with only its answer
 * lost — while a line changed in between is a new line.
 */
export function lineKey(prev: LineKey | null, sig: string, make: () => string): LineKey {
  return prev && prev.sig === sig ? prev : { sig, key: make() };
}

export const isUuid = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);

/**
 * One run at a time: a call during a run joins it, a call after it starts a new
 * one — however the run ended. (An empty queue used to leave the old, finished
 * run in place, and nothing was sent again until the page was reloaded.)
 */
export function oneAtATime(run: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null;
  return () => {
    running ??= run().finally(() => {
      running = null;
    });
    return running;
  };
}
