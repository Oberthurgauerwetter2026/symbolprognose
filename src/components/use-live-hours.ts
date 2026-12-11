import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { getNearbyLightning } from '@/lib/lightning.functions';
import { lightningObserved } from '@/lib/lightning-observed';
import { liveFogFor, liveHours, needsLightning, type LiveHours, type LiveNow, type LiveObservation } from '@/lib/live-hours';
import { currentWeatherSlot } from '@/lib/current-weather-slot';
import { nearestSunStation, observedCondition, radarPhaseNow, radiationOvercast, sunElevation } from '@/lib/current-conditions';
import { getSunStations } from '@/lib/current-conditions.functions';
import { skyOf } from '@/lib/radar-hours';
import { nearestFogObservation } from '@/lib/webcam-fog';
import { getWebcamFog } from '@/lib/webcam-fog.functions';
import { usePointRadarOutlook } from '@/components/overview-radar-outlook';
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

/**
 * Messlage am gewählten Ort mit denselben Quellen wie das grosse Startseiten-Symbol (gleiche Abfragen, darum nur einmal geladen):
 * Radar-Nowcast am Punkt, Sonnenschein und Globalstrahlung der nächsten Station, Webcam-Nebelcheck.
 */
function useLiveObservation(data: ForecastResponse | undefined, location: Place | null, now: Date, enabled: boolean): LiveObservation | null {
  const place = enabled ? location : null;
  const radar = usePointRadarOutlook(place);
  const loadSun = useServerFn(getSunStations);
  const sunStations = useQuery({ queryKey: ['overview-sun-stations'], queryFn: () => loadSun(), enabled: place !== null, staleTime: 5 * 60_000, refetchInterval: 5 * 60_000 });
  const loadFog = useServerFn(getWebcamFog);
  const fog = useQuery({ queryKey: ['overview-webcam-fog'], queryFn: () => loadFog(), enabled: place !== null, staleTime: 60_000, refetchInterval: 60_000 });
  const t = now.getTime();
  let sky: LiveObservation['sky'] = null;
  if (place && data) {
    const index = currentWeatherSlot(data.hourly.time, data.timezone, now);
    const raw = index !== null ? data.hourly.weathercode[index] : undefined;
    const sun = nearestSunStation(sunStations.data ?? [], place.lat, place.lon, t);
    const webcam = nearestFogObservation(fog.data ?? [], place.lat, place.lon, t, sun);
    sky = skyOf(observedCondition({
      modelCode: typeof raw === 'number' && Number.isFinite(raw) ? raw : null,
      radarNow: radar.checking ? null : radarPhaseNow(radar.outlook),
      aloft: radar.aloft, sun,
      webcam: webcam?.status === 'sunny' || webcam?.status === 'clear' || webcam?.status === 'fog' ? webcam.status : null,
      elevation: sunElevation(place.lat, place.lon, t),
      radiationOvercast: radiationOvercast(sunStations.data ?? [], place.lat, place.lon, t),
    }));
  }
  // Solange offen ist, ob der Niederschlag den Boden erreicht (trockene Luft darunter), sagt das Radar über die Stunden nichts aus.
  const usable = place !== null && !radar.checking && !radar.aloft;
  const samples = usable ? radar.samples : null;
  const sourceT = usable ? radar.sourceT : null;
  const phase = radar.outlook?.phase;
  const groundPhase = usable && phase && phase !== 'dry' ? phase : null;
  return useMemo(() => place === null ? null : { samples, sourceT, groundPhase, sky },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur ob ein Ort gewählt ist, zählt
    [place === null, samples, sourceT, groundPhase, sky]);
}

/** Laufende und nächste Stunden an Radar-Nowcast, gemessene Bewölkung, Live-Nebel und geortete Blitze angleichen; Einbettungen schalten es aus. */
export function useLiveHours(data: ForecastResponse | undefined, location: Place | null, now: Date, enabled = true): LiveHours {
  const live = useQuery<LiveNow | null>({ queryKey: LIVE_NOW_KEY, queryFn: () => null, enabled: false, staleTime: Infinity, gcTime: 30 * 60_000 });
  const observed = useLiveObservation(data, location, now, enabled);
  const lightning = useNearbyLightning(location, enabled && (needsLightning(data, now) || observed?.groundPhase === 'rain' || observed?.groundPhase === 'sleet'));
  const fog = enabled ? liveFogFor(live.data, location, now.getTime()) : null;
  const struck = enabled && lightningObserved(lightning.data);
  const minute = Math.floor(now.getTime() / 60_000);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `now` zählt minutenweise
  return useMemo(() => liveHours(enabled ? data : undefined, now, fog, struck, observed), [data, minute, fog, struck, enabled, observed]);
}
