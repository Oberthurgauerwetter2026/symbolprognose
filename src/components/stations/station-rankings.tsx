import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CloudRain, Snowflake, Thermometer, type LucideIcon } from 'lucide-react';
import { WindsockIcon } from '@/components/warnings/hazard-icons';
import { SourceFooter } from '@/components/source-footer';
import { sumsQuery } from '@/lib/station-series-query';
import { formatStationValue, type ExtremeStat } from '@/lib/station-extremes';
import { rankStations, RANK_METRICS, type RankMetric, type RankPeriod } from '@/lib/station-ranking';
import { sumRange } from '@/lib/station-series';
import { anchorLabel, Choice } from './controls';

const PERIODS: { id: RankPeriod; label: string }[] = [{ id: 'today', label: 'Heute' }, { id: 'yesterday', label: 'Gestern' }, { id: 'month', label: 'Monat' }];
const CARDS: Record<RankMetric, { label: string; stat: ExtremeStat; icon: LucideIcon | typeof WindsockIcon }> = {
  tempMax: { label: 'Höchsttemperaturen', stat: 'max', icon: Thermometer },
  tempMin: { label: 'Tiefsttemperaturen', stat: 'min', icon: Snowflake },
  gust: { label: 'Stärkste Windböen', stat: 'gust', icon: WindsockIcon },
  rain: { label: 'Niederschlagssummen', stat: 'rain', icon: CloudRain },
};

/** Ranglisten aller Stationen für heute, gestern oder den laufenden Monat; dieselben Tageswerte wie die Summen. */
export function StationRankings({ period, today, onChange }: { period: RankPeriod; today: string; onChange: (period: RankPeriod) => void }) {
  const range = sumRange(period, today, today);
  const sums = useQuery({ ...sumsQuery(range.from, range.to), placeholderData: keepPreviousData });
  const stations = sums.data?.stations ?? [];
  const note = sums.isPending ? 'Messwerte werden geladen …' : sums.data?.failed ? 'Die Messwerte sind momentan nicht erreichbar.' : '';
  return <section aria-label="Ranglisten">
    <div className="rounded-md bg-card p-3 shadow-md">
      <div role="group" aria-label="Zeitraum" className="flex items-center gap-1">
        {PERIODS.map(p => <Choice key={p.id} active={p.id === period} onClick={() => onChange(p.id)}>{p.label}</Choice>)}
        {period === 'month' && <span className="ml-2 text-sm text-muted-foreground">{anchorLabel('month', today)}</span>}
      </div>
    </div>
    {note && <p role="status" className="mt-3 rounded-md bg-card p-3 text-center text-sm shadow-md">{note}</p>}
    <div data-mobile-fit-table className="mt-3 overflow-auto">
      <div className="grid gap-3 md:grid-cols-2">
        {RANK_METRICS.map(metric => {
          const card = CARDS[metric], rows = rankStations(stations, metric);
          return <article key={metric} aria-label={card.label} className="overflow-hidden rounded-md bg-card shadow-md">
            <h2 className="flex items-center gap-2 border-b border-border px-3 py-2.5 text-sm font-semibold"><card.icon className="size-4 text-accent" />{card.label}</h2>
            {rows.length === 0 ? <p className="px-3 py-5 text-center text-sm text-muted-foreground">{note ? '…' : 'Noch keine Messwerte'}</p>
              : <ol className="divide-y divide-border/60">{rows.map((row, i) => <li key={row.id} className="relative grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-2 px-3 py-2 text-sm">
                <span aria-hidden className={`absolute bottom-0 left-0 h-0.5 ${i === 0 ? 'bg-accent' : 'bg-accent/30'}`} style={{ width: `${row.share}%` }} />
                <span className={`grid size-6 place-items-center rounded-full text-xs tabular-nums ${i === 0 ? 'bg-accent font-semibold text-accent-foreground' : 'text-muted-foreground'}`}>{i + 1}</span>
                <span className={`truncate ${i === 0 ? 'font-semibold' : ''}`}>{row.name}<span className="ml-1.5 text-[10px] font-normal text-muted-foreground">{row.source === 'meteoswiss' ? 'MCH' : 'OWT'}</span></span>
                <span className={`whitespace-nowrap tabular-nums ${i === 0 ? 'font-bold' : 'font-semibold'}`}>{formatStationValue(row.value, card.stat)}</span>
              </li>)}</ol>}
          </article>;
        })}
      </div>
    </div>
    <SourceFooter data="eigene Stationen, MeteoSchweiz" className="mt-2" />
  </section>;
}
