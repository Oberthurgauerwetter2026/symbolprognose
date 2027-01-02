import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useLayoutEffect, useMemo, useState } from 'react';
import { useOverviewForecast } from '@/components/use-overview-forecast';
import { useMeasuredHourly } from '@/components/use-measured-hourly';
import { currentWeatherSlot } from '@/lib/current-weather-slot';
import { weatherLabel } from '@/lib/weather';
import { IconClear, IconClearNight, IconCloudy, IconFogKind, IconMostlyClear, IconPartlyCloudy, IconRain, IconSleet, IconSnow, IconThunderstorm, WeatherIcon } from '@/components/weather-icons';
import { OverviewRadarOutlook, usePointRadarOutlook } from '@/components/overview-radar-outlook';
import { getLayerStations, getSunStations } from '@/lib/current-conditions.functions';
import { FOG_ENGINE_ENABLED, FOG_WMO, diagnoseFog, fogKindOfWmo } from '@/lib/fog-engine';
import { NOW_LABELS, mchSymbolLabel, nearestSunStation, observedCondition, radarPhaseNow, radiationOvercast, sunElevation, type NowKind } from '@/lib/current-conditions';
import { homeNightShare, homeSymbolDaylight, readHomeSymbol, saveHomeSymbol, selectHomeSymbol, type HomeSymbol, type SavedHomeSymbol } from '@/lib/home-symbol';
import { getWebcamFog } from '@/lib/webcam-fog.functions';
import { nearestFogObservation } from '@/lib/webcam-fog';
import { useNearbyLightning, usePublishLiveNow } from '@/components/use-live-hours';
import { CurrentMoonPhase } from '@/components/weather-icons/moon-artwork';
import { currentMoonLight } from '@/components/weather-icons/moon-shape';
import { lightningObserved } from '@/lib/lightning-observed';

function ObservedIcon({ kind, isDay }: { kind: NowKind; isDay: boolean }) {
  const p = { size: 96 };
  switch (kind) {
    case 'clear': return isDay ? <IconClear {...p} /> : <IconClearNight {...p} />;
    case 'mostly-clear': return <IconMostlyClear isDay={isDay} {...p} />;
    case 'partly-cloudy': return <IconPartlyCloudy isDay={isDay} {...p} />;
    case 'cloudy': return <IconCloudy {...p} />;
    case 'fog': case 'freezing-fog': case 'stratus': case 'fog-sun': case 'fog-patches': return <IconFogKind kind={kind} isDay={isDay} {...p} />;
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
  derived: 'Aktueller Zustand · Nebel aus Stationsmessungen abgeleitet (Feuchte, Temperatur, Inversion); Niederschlag vom Radar',
  lightning: 'Aktueller Zustand · Niederschlag vom Radar, Blitze geortet von Blitzortung.org',
};

/** Grosses Symbol der Startseite: gemessener IST-Zustand (Radar, Sonnenschein), sonst die Lokalprognose der aktuellen Stunde. */
export function OverviewWeatherSymbol({ location, onNightShareChange }: { location: { lat: number; lon: number } | null; onNightShareChange?: (percent: number | null) => void }) {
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
  const elevation = location ? sunElevation(location.lat, location.lon, now) : 0;
  const radarNow = checking ? null : radarPhaseNow(outlook);
  // Stationssäule für die Nebelerkennung: nur bei trockenem Radar und ohne gemessenen Sonnenschein nötig.
  const fogCandidate = FOG_ENGINE_ENABLED && location !== null && (radarNow === null || radarNow === 'dry') && !(elevation > 0 && (sun === null || sun.minutes >= 8));
  const loadLayers = useServerFn(getLayerStations);
  const layers = useQuery({ queryKey: ['overview-layer-stations'], queryFn: () => loadLayers(), enabled: fogCandidate, staleTime: 5 * 60_000, refetchInterval: 5 * 60_000 });
  const pick = (values: number[] | undefined) => { const v = index !== null ? values?.[index] : undefined; return typeof v === 'number' && Number.isFinite(v) ? v : null; };
  const fogNow = fogCandidate && location && layers.data ? diagnoseFog({
    ...location, now, stations: layers.data.stations, daylight: elevation > 0, sunMinutes: sun?.minutes ?? null,
    model: data ? { low: pick(data.hourly.cloud_cover_low), mid: pick(data.hourly.cloud_cover_mid), wind: pick(data.hourly.windspeed_10m), code, mchCode: pick(data.hourly.weathercode_mch), windDir: pick(data.hourly.winddirection_10m) } : null,
  }) : null;
  // Geortete Blitze stehen über dem Modell-Gewitter-Gate; gefragt wird nur, wenn das Radar Niederschlag misst.
  const lightning = useNearbyLightning(location, radarNow === 'rain' || radarNow === 'sleet');
  const publishLive = usePublishLiveNow();
  const condition = location ? observedCondition({
    modelCode: code,
    // Solange offen ist, ob der Niederschlag den Boden erreicht, entscheidet das Radar noch nicht.
    radarNow,
    fog: fogNow,
    lightning: lightningObserved(lightning.data),
    aloft,
    sun,
    webcam: webcam?.status === 'sunny' || webcam?.status === 'clear' || webcam?.status === 'fog' ? webcam.status : null,
    elevation,
    radiationOvercast: radiationOvercast(sunStations.data ?? [], location.lat, location.lon, now),
  }) : null;
  // Gleicher Messabgleich wie die Stundenvorschau: bei 1–2 °C entscheidet die gemessene Luftsäule über Regen oder Schnee.
  const measuredHour = useMeasuredHourly(data, location, new Date(now));
  const mchCode = index !== null ? measuredHour.get(index)?.mchCode ?? data?.hourly.weathercode_mch?.[index] : undefined;
  const isDay = data ? homeSymbolDaylight(now, data.timezone, data.daily) : elevation >= -0.833;
  const nightShare = location ? homeNightShare(elevation) : null;
  useLayoutEffect(() => {
    onNightShareChange?.(nightShare);
  }, [nightShare, onNightShareChange]);
  const kind = condition?.kind;
  const source = condition?.source;
  const current = useMemo<HomeSymbol | null>(() => {
    if (!kind || !source) return null;
    const nextCondition = kind === 'model' ? { kind, source: 'model' } as const : { kind, source: source === 'webcam' || source === 'station' || source === 'derived' || source === 'lightning' ? source : 'radar' } as const;
    return { condition: nextCondition, code, mchCode: mchCode ?? null, isDay };
  }, [kind, source, code, mchCode, isDay]);
  const settling = radarSettling || (condition?.kind === 'model' && forecast.isPending) || ((radarNow === null || radarNow === 'dry') && sunStations.isPending) || (fogCandidate && layers.isPending);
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
    // Beobachteter Nebel für die Stundenansichten desselben Orts; jede andere Beobachtung löscht ihn.
    const observedKind = current.condition.kind;
    publishLive({ lat, lon, t: snapshot.savedAt, fog: observedKind !== 'model' && observedKind in FOG_WMO ? fogKindOfWmo(FOG_WMO[observedKind as keyof typeof FOG_WMO]) : null });
  }, [current, settling, lat, lon, publishLive]);
  const display = selectHomeSymbol(current, saved, location, settling, Date.now(), isDay);
  const shown = display?.condition;
  const label = !display ? null : display.condition.kind === 'model' ? mchSymbolLabel(display.mchCode) ?? (display.code !== null ? weatherLabel(display.code) : null) : NOW_LABELS[display.condition.kind];
  return <div className="flex w-28 shrink-0 flex-col items-center gap-1 text-foreground sm:w-40 [&_svg]:size-24 sm:[&_svg]:size-32" title={shown ? SOURCE_HINT[shown.source] : 'Aktuelles Wettersymbol'}>
    <div className="home-symbol-aura" data-home-aura={display && nightShare !== null ? '' : undefined} role="img" aria-label={label ? `Wetter aktuell: ${label}` : 'Wettersymbol nicht verfügbar'}>
    <CurrentMoonPhase light={currentMoonLight(now)}>
    {shown && shown.kind !== 'model' ? <ObservedIcon kind={shown.kind} isDay={display?.isDay ?? true} />
      : display && display.code !== null ? <WeatherIcon code={display.code} {...(display.mchCode !== null ? { mchCode: display.mchCode } : {})} isDay={display.isDay} size={96} />
      : <span className="flex h-24 items-center text-2xl text-muted-foreground sm:h-32">—</span>}
    </CurrentMoonPhase>
    </div>
    <span className="text-center text-xs text-muted-foreground">{label ?? (settling ? 'Wetter lädt …' : 'Nicht verfügbar')}</span>
    <OverviewRadarOutlook location={location} />
  </div>;
}
