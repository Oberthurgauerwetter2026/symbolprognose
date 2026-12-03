import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { getNearbyLightning } from '@/lib/lightning.functions';
import { lightningObserved } from '@/lib/lightning-observed';
import { liveFogFor, liveHours, needsLightning, type LiveHours, type LiveNow } from '@/lib/live-hours';
import type { ForecastResponse } from '@/lib/weather';

const LIVE_NOW_KEY = ['live-now'] as const;
type Place = { lat: number; lon: number };

/** Das Startseiten-Symbol legt hier ab, was es gerade misst; die Stundenansichten lesen es für denselben Ort. */
export function usePublishLiveNow() {
  const client = useQueryClient();
  return useCallback((value: LiveNow | null) => { client.setQueryData(LIVE_NOW_KEY, value); }, [client]);
}

export function useNearbyLightning(location: Place | null, enabled: boolean) {
  const load = useServerFn(getNearbyLightning);
  const lat = location?.lat, lon = location?.lon;
  return useQuery({
    queryKey: ['nearby-lightning', lat?.toFixed(2), lon?.toFixed(2)],
    queryFn: () => load({ data: { lat: lat ?? 0, lon: lon ?? 0 } }),
    enabled: enabled && lat !== undefined && lon !== undefined,
    staleTime: 60_000, refetchInterval: 2 * 60_000,
  });
}

/** Laufende und nächste Stunden an Live-Nebel und geortete Blitze angleichen; Einbettungen schalten es aus. */
export function useLiveHours(data: ForecastResponse | undefined, location: Place | null, now: Date, enabled = true): LiveHours {
  const live = useQuery<LiveNow | null>({ queryKey: LIVE_NOW_KEY, queryFn: () => null, enabled: false, staleTime: Infinity, gcTime: 30 * 60_000 });
  const lightning = useNearbyLightning(location, enabled && needsLightning(data, now));
  const fog = enabled ? liveFogFor(live.data, location, now.getTime()) : null;
  const struck = enabled && lightningObserved(lightning.data);
  const minute = Math.floor(now.getTime() / 60_000);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `now` zählt minutenweise
  return useMemo(() => liveHours(enabled ? data : undefined, now, fog, struck), [data, minute, fog, struck, enabled]);
}
