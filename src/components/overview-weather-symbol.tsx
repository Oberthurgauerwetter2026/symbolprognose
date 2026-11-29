import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useOverviewForecast } from '@/components/use-overview-forecast';
import { currentWeatherSlot } from '@/lib/current-weather-slot';
import { isDayAtIso, weatherLabel } from '@/lib/weather';
import { IconClear, IconCloudy, IconFog, IconMostlyClear, IconPartlyCloudy, IconRain, IconSleet, IconSnow, IconThunderstorm, WeatherIcon } from '@/components/weather-icons';
import { OverviewRadarOutlook, usePointRadarOutlook } from '@/components/overview-radar-outlook';
import { getSunStations } from '@/lib/current-conditions.functions';
import { NOW_LABELS, nearestSunStation, observedCondition, radarPhaseNow, sunElevation, type NowKind } from '@/lib/current-conditions';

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
  station: 'Aktueller Zustand · Radar und Sonnenscheinmessung MeteoSchweiz',
  model: 'Aktuelles Wettersymbol · Lokalprognose MeteoSchweiz / DWD',
};

/** Grosses Symbol der Startseite: gemessener IST-Zustand (Radar, Sonnenschein), sonst die Lokalprognose der aktuellen Stunde. */
export function OverviewWeatherSymbol({ location }: { location: { lat: number; lon: number } | null }) {
  const forecast = useOverviewForecast(location);
  const { outlook, now, aloft, checking } = usePointRadarOutlook(location);
  const loadSun = useServerFn(getSunStations);
  const sunStations = useQuery({ queryKey: ['overview-sun-stations'], queryFn: () => loadSun(), enabled: location !== null, staleTime: 5 * 60_000, refetchInterval: 5 * 60_000 });
  const data = forecast.data;
  const index = data ? currentWeatherSlot(data.hourly.time, data.timezone, new Date(now)) : null;
  const raw = index !== null ? data?.hourly.weathercode[index] : undefined;
  const code = typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
  const condition = location ? observedCondition({
    modelCode: code,
    // Solange offen ist, ob der Niederschlag den Boden erreicht, entscheidet das Radar noch nicht.
    radarNow: checking ? null : radarPhaseNow(outlook),
    aloft,
    sun: sunStations.data ? nearestSunStation(sunStations.data, location.lat, location.lon, now) : null,
    elevation: sunElevation(location.lat, location.lon, now),
  }) : null;
  const label = !condition ? null : condition.kind === 'model' ? (code !== null ? weatherLabel(code) : null) : NOW_LABELS[condition.kind];
  const mchCode = index !== null ? data?.hourly.weathercode_mch?.[index] : undefined;
  return <div className="flex w-28 shrink-0 flex-col items-center gap-1 text-foreground sm:w-40 [&_svg]:size-24 sm:[&_svg]:size-32" title={condition ? SOURCE_HINT[condition.source] : 'Aktuelles Wettersymbol'}>
    <div role="img" aria-label={label ? `Wetter aktuell: ${label}` : 'Wettersymbol nicht verfügbar'}>
    {condition && condition.kind !== 'model' ? <ObservedIcon kind={condition.kind} />
      : condition && code !== null && data && index !== null ? <WeatherIcon code={code} {...(mchCode !== undefined ? { mchCode } : {})} isDay={isDayAtIso(data.hourly.time[index] ?? '', data.daily)} size={96} />
      : <span className="flex h-24 items-center text-2xl text-muted-foreground sm:h-32">—</span>}
    </div>
    <span className="text-center text-xs text-muted-foreground">{label ?? (forecast.isFetching ? 'Wetter lädt …' : 'Nicht verfügbar')}</span>
    <OverviewRadarOutlook location={location} />
  </div>;
}
