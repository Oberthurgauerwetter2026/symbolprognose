import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { WeatherIcon } from '@/components/weather-icons';
import { useOverviewForecast } from '@/components/use-overview-forecast';
import { useMeasuredHourly } from '@/components/use-measured-hourly';
import { useLiveHours } from '@/components/use-live-hours';
import { freezingMarginAt } from '@/lib/live-hours';
import { upcomingWeatherSlots } from '@/lib/current-weather-slot';
import { isDayAtIso, weatherLabel } from '@/lib/weather';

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
  const adjusted = useMeasuredHourly(data, location, now);
  const live = useLiveHours(data, location, now);
  if (!location) return null;
  return <Button asChild variant="ghost" className={`weather-dark mt-4 block h-auto w-full overflow-hidden rounded-md border border-border bg-card p-0 text-left text-foreground hover:bg-card hover:text-foreground${morph ? ' morph-card' : ''}`}>
    <Link to="/karten/lokal" search={{ lat: location.lat, lon: location.lon, name: location.name }} viewTransition onClick={onOpen} aria-label={`Ausführliche Lokalprognose für ${location.name} öffnen`}>
      <span className="flex items-center justify-between gap-3 border-b border-border px-3 py-2 text-sm font-semibold">
        Nächste Stunden
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground" title="Lokalprognose öffnen" aria-hidden="true">
          <Plus className="size-4" strokeWidth={1.75} />
        </span>
      </span>
      {data && slots.length ? <span className="flex touch-auto overflow-x-auto overscroll-x-contain">
        {slots.map(index => {
          const time = data.hourly.time[index];
          if (!time) return null;
          // Jetzt Gemessenes (Nebel, geortete Blitze) geht der Modellstunde vor, solange die Prognose es stützt.
          const liveHour = live.get(index);
          const code = liveHour?.code ?? data.hourly.weathercode[index];
          const fitted = adjusted.get(index);
          const fit = liveHour ? undefined : fitted;
          // Vom Radar oder der Himmelsmessung berichtigte Stunden zeichnen nur ihren Code: die Modellmenge würde den Regen zurückholen.
          const plain = liveHour?.plain === true;
          const margin = freezingMarginAt(data, index);
          const temp = fitted?.temp ?? data.hourly.temperature_2m[index];
          const rain = data.hourly.precipitation[index];
          // Auch unveränderte, physikalisch bestätigte Schneephasen dürfen nicht am trockenen Temperatur-Gate scheitern.
          const measured = fit?.phase ? fit : null;
          const mchCode = liveHour ? undefined : fit?.mchCode ?? data.hourly.weathercode_mch?.[index];
          const validCode = typeof code === 'number' && Number.isFinite(code);
          return <span key={time} className="flex min-w-[76px] flex-1 flex-col items-center gap-1 border-r border-border px-2 py-3 text-center last:border-r-0">
            <span className="text-xs font-medium text-muted-foreground">{time.slice(11, 16)}</span>
            <span className="flex h-10 items-center [&_svg]:size-10!" role="img" aria-label={liveHour?.label ?? measured?.label ?? (validCode ? weatherLabel(code) : 'Wetter nicht verfügbar')}>
              {validCode ? <WeatherIcon code={code} {...(mchCode !== undefined ? { mchCode } : {})} isDay={isDayAtIso(time, data.daily)} size={40} {...(!measured && typeof temp === 'number' && Number.isFinite(temp) ? { temp } : {})} {...(!plain && typeof rain === 'number' && Number.isFinite(rain) ? { precip: rain } : {})} {...(margin !== undefined ? { freezingMargin: margin } : {})} /> : '—'}
            </span>
            <span className="text-base font-semibold tabular-nums">{typeof temp === 'number' && Number.isFinite(temp) ? `${Math.round(temp)}°` : '—'}</span>
          </span>;
        })}
      </span> : <span role="status" className="block px-3 py-5 text-sm text-muted-foreground">{forecast.isFetching ? 'Lokalprognose lädt …' : 'Stundenprognose momentan nicht verfügbar'}</span>}
    </Link>
  </Button>;
}