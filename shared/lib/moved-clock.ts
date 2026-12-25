/**
 * For evals and development screens only. Moves the clock so that it reads `start` now and runs on from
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
