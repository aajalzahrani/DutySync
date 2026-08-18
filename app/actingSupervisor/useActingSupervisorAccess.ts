import { useEffect, useMemo, useState } from 'react';
import type { RosterItem } from '../useRoster';
import { resolveActingSupervisorAccess } from './actingSupervisorAccess';

export function useActingSupervisorAccess(
  rosterItems: readonly RosterItem[] | null | undefined,
  enabled = true,
) {
  const [clockTick, setClockTick] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled) return undefined;
    setClockTick(Date.now());
    const timer = setInterval(() => setClockTick(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [enabled]);

  return useMemo(
    () => enabled ? resolveActingSupervisorAccess(rosterItems, new Date(clockTick)) : null,
    [enabled, rosterItems, clockTick],
  );
}
