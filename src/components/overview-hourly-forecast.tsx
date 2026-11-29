import { Link } from '@tanstack/react-router';
import { ArrowUpRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { WeatherIcon } from '@/components/weather-icons';
import { useOverviewForecast } from '@/components/use-overview-forecast';
import { useMeasuredColumn } from '@/components/use-measured-column';
import { currentWeatherSlot, upcomingWeatherSlots } from '@/lib/current-weather-slot';
import { adjustHour, forecastPhase, hourColumn, projectedWarm, type HourPhase } from '@/lib/hourly-phase';
import { isDayAtIso, weatherLabel } from '@/lib/weather';

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const stamp = (time: string | undefined) => time ? Date.parse(`${time.replace(/Z$/, '')}Z`) : NaN;
/** Symbol und Bezeichnung, wenn die Messung die Niederschlagsart des Modells ersetzt. */
const MEASURED: Record<HourPhase, { label: string; light: number; code: number }> = {
  rain: { label: 'Regen', light: 6, code: 8 },
  sleet: { label: 'Schneeregen', light: 21, code: 21 },
  snow: { label: 'Schnee', light: 15, code: 15 },
};

export function OverviewHourlyForecast({ location, onOpen, morph }: {
  location: { name: string; lat: number; lon: number } | null;
  onOpen: () => void;
  morph: boolean;
}) {
  const forecast = useOverviewForecast(location);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const update = () => setNow(new Date());
    const timer = window.setInterval(update, 60_000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); document.removeEventListener('visibilitychange', update); };
  }, []);
  const data = forecast.data;
  const slots = data && location ? upcomingWeatherSlots(data.hourly.time, data.timezone, now) : [];
  // Abgleich mit der Messung nur bei winterlichem Niederschlag in den nächsten Stunden.
  const current = data ? currentWeatherSlot(data.hourly.time, data.timezone, now) : null;
  const tempNow = data && current !== null ? data.hourly.temperature_2m[current] : undefined;
  const startedAt = data && current !== null ? stamp(data.hourly.time[current]) : NaN;
  const hours = data && finite(tempNow) ? slots.flatMap(index => {
    const temp = data.hourly.temperature_2m[index], lead = (stamp(data.hourly.time[index]) - startedAt) / 3_600_000;
    const phase = forecastPhase(data.hourly.weathercode[index], data.hourly.weathercode_mch?.[index]);
    return finite(temp) && Number.isFinite(lead) ? [{ index, temp, lead, phase }] : [];
  }) : [];
  const wintry = hours.some(hour => hour.lead <= 8 && hour.phase !== null && (hour.phase !== 'rain' || hour.temp <= 6));
  const { stations, model } = useMeasuredColumn(location, wintry);
  const timeline = model.data?.timeline ?? [];
  // Prognosezeiten sind lokale Wandzeiten; Druckflächen tragen UTC. Nur der Stundenabstand verbindet beide.
  const modelStartedAt = Math.floor(now.getTime() / 3_600_000) * 3_600_000;
  const currentLayers = timeline.find(entry => entry.t === modelStartedAt)?.layers ?? null;
  const column = wintry && location && stations.data && !model.isPending
    ? hourColumn({ lat: location.lat, lon: location.lon, now: now.getTime(), stations: stations.data.stations, model: currentLayers, elevation: model.data?.elevation ?? null })
    : null;
  const adjusted = new Map(column && data && finite(tempNow) && Math.abs(column.ground - tempNow) <= 5 ? hours.filter(hour => hour.lead <= 8).map(hour => {
    const rain = data.hourly.precipitation[hour.index];
    const futureLayers = timeline.find(entry => entry.t === modelStartedAt + hour.lead * 3_600_000)?.layers ?? null;
    return [hour.index, adjustHour({ phase: hour.phase, temp: hour.temp, tempNow, precip: finite(rain) ? rain : null, lead: hour.lead, column, warm: projectedWarm(column, currentLayers, futureLayers) })] as const;
  }) : []);
  if (!location) return null;
  return <Button asChild variant="ghost" className={`weather-dark mt-4 block h-auto w-full overflow-hidden rounded-md border border-border bg-card p-0 text-left text-foreground hover:bg-card hover:text-foreground${morph ? ' morph-card' : ''}`}>
    <Link to="/karten/lokal" search={{ lat: location.lat, lon: location.lon, name: location.name }} viewTransition onClick={onOpen} aria-label={`Ausführliche Lokalprognose für ${location.name} öffnen`}>
      <span className="flex items-center justify-between border-b border-border px-3 py-2 text-sm font-semibold">Nächste Stunden<ArrowUpRight className="size-4 text-accent" /></span>
      {data && slots.length ? <span className="flex touch-auto overflow-x-auto overscroll-x-contain">
        {slots.map(index => {
          const time = data.hourly.time[index];
          if (!time) return null;
          const code = data.hourly.weathercode[index];
          const fit = adjusted.get(index);
          const temp = fit?.temp ?? data.hourly.temperature_2m[index];
          const rain = data.hourly.precipitation[index];
          // Auch unveränderte, physikalisch bestätigte Schneephasen dürfen nicht am trockenen Temperatur-Gate scheitern.
          const phase = fit ? fit.phase ?? forecastPhase(code, data.hourly.weathercode_mch?.[index]) : null;
          const measured = phase ? MEASURED[phase] : null;
          const mchCode = measured ? (finite(rain) && rain < 0.5 ? measured.light : measured.code) : data.hourly.weathercode_mch?.[index];
          const validCode = typeof code === 'number' && Number.isFinite(code);
          return <span key={time} className="flex min-w-[76px] flex-1 flex-col items-center gap-1 border-r border-border px-2 py-3 text-center last:border-r-0">
            <span className="text-xs font-medium text-muted-foreground">{time.slice(11, 16)}</span>
            <span className="flex h-10 items-center [&_svg]:size-10!" role="img" aria-label={measured ? measured.label : validCode ? weatherLabel(code) : 'Wetter nicht verfügbar'}>
              {validCode ? <WeatherIcon code={code} {...(mchCode !== undefined ? { mchCode } : {})} isDay={isDayAtIso(time, data.daily)} size={40} {...(!measured && typeof temp === 'number' && Number.isFinite(temp) ? { temp } : {})} {...(typeof rain === 'number' && Number.isFinite(rain) ? { precip: rain } : {})} /> : '—'}
            </span>
            <span className="text-base font-semibold tabular-nums">{typeof temp === 'number' && Number.isFinite(temp) ? `${Math.round(temp)}°` : '—'}</span>
          </span>;
        })}
      </span> : <span role="status" className="block px-3 py-5 text-sm text-muted-foreground">{forecast.isFetching ? 'Lokalprognose lädt …' : 'Stundenprognose momentan nicht verfügbar'}</span>}
    </Link>
  </Button>;
}