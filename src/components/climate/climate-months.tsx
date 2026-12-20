import { BarChart3, CloudRain, Thermometer } from 'lucide-react';
import { chronicleMonthSelectable } from '@/lib/climate-chronicle';
import type { ClimateRegionMonth } from '@/lib/climate-monitor.server';
import { num, signed } from './climate-monitor';

const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

type Kind = 'temp' | 'rain';
function MonthChart({ months, selected, kind, onSelect }: { months: ClimateRegionMonth[]; selected: number | null; kind: Kind; onSelect: (month: number) => void }) {
  const value = (m: ClimateRegionMonth) => kind === 'temp' ? m.region.tempDev : m.region.rainRatio === null ? null : (m.region.rainRatio - 1) * 100;
  const values = months.flatMap(m => { const v = value(m); return chronicleMonthSelectable(m) && v !== null ? [Math.abs(v)] : []; });
  const max = Math.max(kind === 'temp' ? 3 : 50, ...values) * 1.08;
  const title = kind === 'temp' ? 'Temperaturabweichung' : 'Niederschlagsabweichung';
  const move = (from: number, direction: -1 | 1) => {
    for (let i = from + direction; i >= 0 && i < 12; i += direction) {
      if (!chronicleMonthSelectable(months[i])) continue;
      onSelect(i);
      document.getElementById(`climate-${kind}-month-${i}`)?.focus();
      return;
    }
  };
  const Icon = kind === 'temp' ? Thermometer : CloudRain;
  return <section aria-label={title} className="min-w-0 first:pb-6 last:pt-6 md:first:pb-0 md:first:pr-6 md:last:pt-0 md:last:pl-6">
    <div className="flex items-baseline justify-between gap-2 px-1">
      <h4 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-card-foreground"><Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />{title}</h4>
      <p className="text-xs text-muted-foreground">{kind === 'temp' ? '°C' : '%'}</p>
    </div>
    <div className="mt-3 grid grid-cols-12 gap-0.5 sm:gap-1" role="group" aria-label={`${title}: Monat wählen`}>
      {months.map(m => {
        const v = value(m), selectable = chronicleMonthSelectable(m), active = selected === m.month;
        const name = NAMES[m.month] ?? '', short = MONTHS[m.month] ?? '';
        const reading = v === null ? 'keine Einordnung' : kind === 'temp' ? `${signed(v, 1)} °C gegenüber dem langjährigen Schnitt` : `${num(Math.abs(v))} % ${v >= 0 ? 'mehr' : 'weniger'} als der langjährige Schnitt`;
        const height = v === null ? 0 : Math.max(2, Math.abs(v) / max * 100);
        const color = kind === 'temp' ? (v ?? 0) >= 0 ? '#ff8a5c' : '#6fb8ff' : (v ?? 0) >= 0 ? '#38c6d9' : '#f6c343';
        return <button key={m.month} id={`climate-${kind}-month-${m.month}`} type="button" disabled={!selectable} aria-pressed={active} aria-keyshortcuts="ArrowLeft ArrowRight" aria-label={`${name}: ${selectable ? reading : m.finished ? 'zu wenige Messwerte' : 'noch nicht abgeschlossen'}`}
          onClick={() => onSelect(m.month)} onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); move(m.month, e.key === 'ArrowLeft' ? -1 : 1); } }}
          className="group grid h-40 min-w-0 grid-rows-[minmax(0,1fr)_minmax(0,1fr)_auto] rounded-sm px-0.5 outline-hidden transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-white/70 disabled:cursor-default disabled:opacity-35 aria-pressed:bg-white/10 sm:h-44">
          <span className="flex min-h-0 items-end justify-center border-b border-white/35 pb-px" aria-hidden>
            {v !== null && v > 0 && <span className={`w-2/3 max-w-5 rounded-t-sm ${active ? 'ring-1 ring-white/70' : ''}`} style={{ height: `${height}%`, background: color }} />}
          </span>
          <span className="flex min-h-0 items-start justify-center pt-px" aria-hidden>
            {v !== null && v < 0 && <span className={`w-2/3 max-w-5 rounded-b-sm ${active ? 'ring-1 ring-white/70' : ''}`} style={{ height: `${height}%`, background: color }} />}
          </span>
          <span className={`pt-3 pb-2 text-center text-[10px] leading-none sm:text-xs ${active ? 'font-bold text-card-foreground' : 'text-muted-foreground'}`}>{short}</span>
        </button>;
      })}
    </div>
  </section>;
}

/** Zwölf Monatsbalken steuern ausschliesslich die Karten oben; der Jahresbericht darunter bleibt unverändert. */
export function ClimateMonthChronicle({ months, selected, onSelect }: { months: ClimateRegionMonth[]; selected: number | null; onSelect: (month: number) => void }) {
  return <section aria-label="Monatschronik" className="mt-6" data-testid="climate-months">
    <div className="min-w-0">
      <h2 className="flex items-center gap-2 px-1 text-xl font-semibold tracking-tight"><BarChart3 className="size-5 shrink-0 text-muted-foreground" aria-hidden />Monate im Jahresverlauf</h2>
      <p className="mt-1 px-1 text-xs text-muted-foreground">Monat antippen · Karten oben</p>
    </div>
    <div className="mt-4 grid divide-y divide-white/15 rounded-lg bg-card px-3 py-5 shadow-md sm:p-5 md:grid-cols-2 md:divide-x md:divide-y-0">
      <MonthChart months={months} selected={selected} kind="temp" onSelect={onSelect} />
      <MonthChart months={months} selected={selected} kind="rain" onSelect={onSelect} />
    </div>
  </section>;
}
