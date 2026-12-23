import { useEffect, useState } from "react";

/** The time now, moving on while `running`. Use it only where it is shown. */
export function useSecondsClock(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    // Twice a second, so no second is skipped on screen.
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [running]);
  return now;
}
