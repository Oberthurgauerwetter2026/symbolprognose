import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useLayoutEffect, useMemo, useState } from 'react';
import { useOverviewForecast } from '@/components/use-overview-forecast';
import { useMeasuredHourly } from '@/components/use-measured-hourly';
import { currentWeatherSlot } from '@/lib/current-weather-slot';
import { isDayAtIso, weatherLabel } from '@/lib/weather';
import { IconClear, IconCloudy, IconFog, IconMostlyClear, IconPartlyCloudy, IconRain, IconSleet, IconSnow, IconThunderstorm, WeatherIcon } from '@/components/weather-icons';
import { OverviewRadarOutlook, usePointRadarOutlook } from '@/components/overview-radar-outlook';
import { getSunStations } from '@/lib/current-conditions.functions';
import { NOW_LABELS, mchSymbolLabel, nearestSunStation, observedCondition, radarPhaseNow, radiationOvercast, sunElevation, type NowKind } from '@/lib/current-conditions';
import { readHomeSymbol, saveHomeSymbol, selectHomeSymbol, type HomeSymbol, type SavedHomeSymbol } from '@/lib/home-symbol';
import { getWebcamFog } from '@/lib/webcam-fog.functions';
import { nearestFogObservation } from '@/lib/webcam-fog';

function ObservedIcon({ kind }: { kind: NowKind }) {
  const p = { size: 96 };
  switch (kind) {
    case 'clear': return <IconClear {...p} />;
    case 'mostly-clear': return <IconMostlyClear isDay {...p} />;
    case 'partly-cloudy': return <IconPartlyCloudy isDay {...p} />;
    case 'cloudy': return <IconCloudy {...p} />;
    case 'fog': return <IconFog {...p} />;
    case 'sleet': return <IconSleet {...p} />;
    case 'snow': return <IconSnow {...p} />;
    case 'thunder': return <IconThunderstorm {...p} />;
    case 'rain': case 'freezing-rain': return <IconRain {...p} />;
  }
}

const SOURCE_HINT = {
  radar: 'Aktueller Zustand · gemessen vom Niederschlagsradar',
  station: 'Aktueller Zustand · Radar, Sonnenschein und Globalstrahlung MeteoSchweiz',
  model: 'Aktuelles Wettersymbol · Lokalprognose MeteoSchweiz / DWD',
  webcam: 'Aktueller Zustand · örtlicher Webcam-Nebelcheck; Niederschlag vom Radar',
};

/** Grosses Symbol der Startseite: gemessener IST-Zustand (Radar, Sonnenschein), sonst die Lokalprognose der aktuellen Stunde. */
export function OverviewWeatherSymbol({ location }: { location: { lat: number; lon: number } | null }) {
  const forecast = useOverviewForecast(location);
  const { outlook, now, aloft, checking, settling: radarSettling } = usePointRadarOutlook(location);
  const [saved, setSaved] = useState<SavedHomeSymbol | null>(null);
  const loadSun = useServerFn(getSunStations);
  const sunStations = useQuery({ queryKey: ['overview-sun-stations'], queryFn: () => loadSun(), enabled: location !== null, staleTime: 5 * 60_000, refetchInterval: 5 * 60_000 });
  const loadFog = useServerFn(getWebcamFog);
  const fog = useQuery({ queryKey: ['overview-webcam-fog'], queryFn: () => loadFog(), enabled: location !== null, staleTime: 60_000, refetchInterval: 60_000 });
  const sun = location ? nearestSunStation(sunStations.data ?? [], location.lat, location.lon, now) : null;
  const webcam = location ? nearestFogObservation(fog.data ?? [], location.lat, location.lon, now, sun) : null;
  const data = forecast.data;
  const index = data ? currentWeatherSlot(data.hourly.time, data.timezone, new Date(now)) : null;
  const raw = index !== null ? data?.hourly.weathercode[index] : undefined;
  const code = typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
  const condition = location ? observedCondition({
    modelCode: code,
    // Solange offen ist, ob der Niederschlag den Boden erreicht, entscheidet das Radar noch nicht.
    radarNow: checking ? null : radarPhaseNow(outlook),
    aloft,
    sun,
    webcam: webcam?.status === 'sunny' || webcam?.status === 'clear' || webcam?.status === 'fog' ? webcam.status : null,
    elevation: sunElevation(location.lat, location.lon, now),
    radiationOvercast: radiationOvercast(sunStations.data ?? [], location.lat, location.lon, now),
  }) : null;
  // Gleicher Messabgleich wie die Stundenvorschau: bei 1–2 °C entscheidet die gemessene Luftsäule über Regen oder Schnee.
  const measuredHour = useMeasuredHourly(data, location, new Date(now));
  const mchCode = index !== null ? measuredHour.get(index)?.mchCode ?? data?.hourly.weathercode_mch?.[index] : undefined;
  const isDay = data && index !== null ? isDayAtIso(data.hourly.time[index] ?? '', data.daily) : false;
  const kind = condition?.kind;
  const source = condition?.source;
  const current = useMemo<HomeSymbol | null>(() => {
    if (!kind || !source) return null;
    const nextCondition = kind === 'model' ? { kind, source: 'model' } as const : { kind, source: source === 'webcam' ? 'webcam' : source === 'station' ? 'station' : 'radar' } as const;
    return { condition: nextCondition, code, mchCode: mchCode ?? null, isDay };
  }, [kind, source, code, mchCode, isDay]);
  const settling = radarSettling || forecast.isFetching || sunStations.isFetching || fog.isPending;
  const lat = location?.lat;
  const lon = location?.lon;
  // Read only after hydration, but before paint: no model flash on a home remount.
  useLayoutEffect(() => {
    try { setSaved(readHomeSymbol(window.localStorage)); }
    catch { setSaved(null); }
  }, [lat, lon]);
  useLayoutEffect(() => {
    if (settling || lat === undefined || lon === undefined) return;
    if (!current) { setSaved(null); return; }
    const snapshot = { ...current, lat, lon, savedAt: Date.now() };
    setSaved(snapshot);
    try { saveHomeSymbol(window.localStorage, snapshot); } catch { /* Storage unavailable. */ }
  }, [current, settling, lat, lon]);
  const display = selectHomeSymbol(current, saved, location, settling, Date.now());
  const shown = display?.condition;
  const label = !display ? null : display.condition.kind === 'model' ? mchSymbolLabel(display.mchCode) ?? (display.code !== null ? weatherLabel(display.code) : null) : NOW_LABELS[display.condition.kind];
  return <div className="flex w-28 shrink-0 flex-col items-center gap-1 text-foreground sm:w-40 [&_svg]:size-24 sm:[&_svg]:size-32" title={shown ? SOURCE_HINT[shown.source] : 'Aktuelles Wettersymbol'}>
    <div role="img" aria-label={label ? `Wetter aktuell: ${label}` : 'Wettersymbol nicht verfügbar'}>
    {shown && shown.kind !== 'model' ? <ObservedIcon kind={shown.kind} />
      : display && display.code !== null ? <WeatherIcon code={display.code} {...(display.mchCode !== null ? { mchCode: display.mchCode } : {})} isDay={display.isDay} size={96} />
      : <span className="flex h-24 items-center text-2xl text-muted-foreground sm:h-32">—</span>}
    </div>
    <span className="text-center text-xs text-muted-foreground">{label ?? (settling ? 'Wetter lädt …' : 'Nicht verfügbar')}</span>
    <OverviewRadarOutlook location={location} />
  </div>;
}
