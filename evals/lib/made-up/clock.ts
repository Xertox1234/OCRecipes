/**
 * The card eval's day: Wednesday 10 February 2027, half past three in Phoenix
 * (no clock changes). Not a date the Coach's prompt uses in its examples, so
 * one copied from there shows.
 */
export const EVAL_TZ = "America/Phoenix";
export const EVAL_NOW = new Date("2027-02-10T22:30:00Z");
export const EVAL_TODAY = "2027-02-10";

/**
 * Moves this process's clock so that it reads `start` now and runs on from
 * there: the Coach's tools ask for the time themselves. An offset, not a
 * frozen clock, so timeouts and latencies still work. Returns the undo.
 */
export function startClockAt(start: Date): () => void {
  const RealDate = globalThis.Date;
  const offset = start.getTime() - RealDate.now();
  class MovedDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(RealDate.now() + offset);
      else super(...(args as [number]));
    }
    static now() {
      return RealDate.now() + offset;
    }
  }
  globalThis.Date = MovedDate as DateConstructor;
  return () => {
    globalThis.Date = RealDate;
  };
}
