import { useEffect, useState } from 'react';

/**
 * True once `active` has held for `delayMs`. Lets everyone watch a result play out on the canvas
 * before a scorecard covers it.
 */
export function useDelayedReveal(active: boolean, delayMs: number): boolean {
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    if (!active) return;
    const id = window.setTimeout(() => setRevealed(true), delayMs);
    return () => {
      window.clearTimeout(id);
      setRevealed(false);
    };
  }, [active, delayMs]);
  return active && revealed;
}
