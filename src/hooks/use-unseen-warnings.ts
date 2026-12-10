import { useMemo, useSyncExternalStore } from 'react';
import { parseSeen, readSeenRaw, serverSeenRaw, subscribeSeen, unseenWarnings } from '@/lib/warning-seen';

/** Zahl der aktiven Warnungen, die auf diesem Gerät noch nicht in der Warnkarte angesehen wurden. */
export function useUnseenWarningCount(active: readonly string[]): number {
  const raw = useSyncExternalStore(subscribeSeen, readSeenRaw, serverSeenRaw);
  return useMemo(() => unseenWarnings(active, parseSeen(raw)).length, [active, raw]);
}
