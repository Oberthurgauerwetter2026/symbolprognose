import { BarChart3 } from 'lucide-react';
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
  return <section aria-label={title} className="min-w-0">
    <div className="flex items-baseline justify-between gap-2 px-1">
      <h4 className="text-xs font-semibold text-card-foreground">{title}</h4>
      <p className="text-[10px] text-muted-foreground">{kind === 'temp' ? '°C' : '% über/unter Schnitt'}</p>
    </div>
    <div className="mt-2 grid grid-cols-12 gap-0.5" role="group" aria-label={`${title}: Monat wählen`}>
      {months.map(m => {
        const v = value(m), selectable = chronicleMonthSelectable(m), active = selected === m.month;
        const name = NAMES[m.month] ?? '', short = MONTHS[m.month] ?? '';
        const reading = v === null ? 'keine Einordnung' : kind === 'temp' ? `${signed(v, 1)} °C gegenüber dem langjährigen Schnitt` : `${num(Math.abs(v))} % ${v >= 0 ? 'mehr' : 'weniger'} als der langjährige Schnitt`;
        const height = v === null ? 0 : Math.max(2, Math.abs(v) / max * 100);
        const color = kind === 'temp' ? (v ?? 0) >= 0 ? '#ff8a5c' : '#6fb8ff' : (v ?? 0) >= 0 ? '#38c6d9' : '#f6c343';
        return <button key={m.month} id={`climate-${kind}-month-${m.month}`} type="button" disabled={!selectable} aria-pressed={active} aria-keyshortcuts="ArrowLeft ArrowRight" aria-label={`${name}: ${selectable ? reading : m.finished ? 'zu wenige Messwerte' : 'noch nicht abgeschlossen'}`}
          onClick={() => onSelect(m.month)} onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); move(m.month, e.key === 'ArrowLeft' ? -1 : 1); } }}
          className="group grid h-28 min-w-0 grid-rows-[minmax(0,1fr)_minmax(0,1fr)_auto] rounded-sm px-0.5 outline-hidden transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-white/70 disabled:cursor-default disabled:opacity-35 aria-pressed:bg-white/10 aria-pressed:ring-1 aria-pressed:ring-white/40">
          <span className="flex min-h-0 items-end justify-center border-b border-white/35 pb-px" aria-hidden>
            {v !== null && v > 0 && <span className="w-2/3 max-w-5 rounded-t-sm" style={{ height: `${height}%`, background: color }} />}
          </span>
          <span className="flex min-h-0 items-start justify-center pt-px" aria-hidden>
            {v !== null && v < 0 && <span className="w-2/3 max-w-5 rounded-b-sm" style={{ height: `${height}%`, background: color }} />}
          </span>
          <span className={`pt-1 text-center text-[9px] leading-none sm:text-[10px] ${active ? 'font-semibold text-card-foreground' : 'text-muted-foreground'}`}>{short}</span>
        </button>;
      })}
    </div>
  </section>;
}

/** Zwölf Monatsbalken als direkte Auswahl der beiden Regionskarten; die Jahresbilanz bleibt immer erreichbar. */
export function ClimateMonthChronicle({ months, selected, onSelect, onYear }: { months: ClimateRegionMonth[]; selected: number | null; onSelect: (month: number) => void; onYear: () => void }) {
  return <section aria-label="Monatschronik" className="mb-4 rounded-lg bg-card p-3 shadow-md sm:p-4" data-testid="climate-months">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><BarChart3 className="size-4 shrink-0 text-muted-foreground" aria-hidden />Monate im Jahresverlauf</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">Abgeschlossenen Monat antippen und unten auf der Karte ansehen.</p>
      </div>
      <button type="button" aria-pressed={selected === null} onClick={onYear} className="shrink-0 rounded-md bg-white/10 px-3 py-2 text-xs font-medium outline-hidden hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white/70 aria-pressed:bg-white/20 aria-pressed:ring-1 aria-pressed:ring-white/40">Jahresbilanz</button>
    </div>
    <div className="mt-4 grid gap-5 md:grid-cols-2 md:gap-4">
      <MonthChart months={months} selected={selected} kind="temp" onSelect={onSelect} />
      <MonthChart months={months} selected={selected} kind="rain" onSelect={onSelect} />
    </div>
    <p className="mt-3 border-t border-white/10 pt-2 text-[11px] text-muted-foreground">Über der Linie: wärmer beziehungsweise nasser als üblich, darunter kälter beziehungsweise trockener. Laufende oder unvollständige Monate sind nicht wählbar.</p>
  </section>;
}
