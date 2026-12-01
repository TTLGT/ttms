'use client';

import { useEffect, useState } from 'react';

/**
 * The current instant, moved on every `stepMs` while `active` — for the live
 * clocks on the time zone map. Lined up with the turn of the second so a
 * clock showing seconds never sits a beat behind the computer's own.
 *
 * Stops entirely while inactive, and while the tab is hidden (browsers slow
 * timers there anyway); it catches up the moment the tab is looked at again.
 * Nothing here reads or writes anything but the computer's clock.
 */
export function useNow(active: boolean, stepMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      setNow(Date.now());
      if (document.visibilityState === 'hidden') return;
      timer = setTimeout(tick, stepMs - (Date.now() % stepMs) + 5);
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      clearTimeout(timer);
      tick();
    };
    tick();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active, stepMs]);

  return now;
}
