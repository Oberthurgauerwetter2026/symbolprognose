/**
 * Klimamonitor: Jahresbilanz einer Station aus ihren Tageswerten. Rein und getestet.
 * Fehlende Werte zählen nie als null; Bezugswerte werden nur über jene Kalendertage summiert,
 * für die die Station selbst einen Wert hat – so ist der Vergleichszeitraum immer identisch.
 */
export interface ClimateDay { day: string; tavg: number | null; tmin: number | null; tmax: number | null; rain: number | null; /** km/h */ gust: number | null; tminAt: string | null; tmaxAt: string | null; gustAt: string | null }
export type NormKey = 'tavg' | 'rain' | 'summer' | 'hot' | 'veryHot' | 'tropical' | 'frost' | 'ice' | 'rainDay';
/** Mittel je Kalendertag (365 Werte, ohne 29. Februar) über die Bezugsperiode. */
export interface ClimateNorm { station: string; source: string; from: number; to: number; days: Record<NormKey, number[]>; /** Offizielle Jahresnorm der Temperatur; gilt nur für ein lückenloses ganzes Jahr. */ yearTavg?: number }
/** Standortbezogene Norm: zwölf Monatsmittel und das Jahresmittel der Temperatur in °C, dazu zwölf Monatssummen des Niederschlags in mm (null = keine). */
export interface TempNorm { months: number[]; year: number; rainMonths?: number[] | null }
export type CountKey = 'summer' | 'hot' | 'veryHot' | 'tropical' | 'frost' | 'ice' | 'rainDay' | 'dryDay' | 'gust60' | 'gust75';
export const COUNT_KEYS: readonly CountKey[] = ['summer', 'hot', 'veryHot', 'tropical', 'frost', 'ice', 'rainDay', 'dryDay', 'gust60', 'gust75'];
export interface ClimateValue { value: number; norm: number | null }
export interface ClimateExtreme { value: number; at: string }
export interface ClimateSpell { days: number; from: string; to: string }
export interface ClimateMonth { month: number; days: number; /** Messtage für die Monatsbilanz und ihre Vollständigkeitsprüfung. */ tempDays: number; rainDays: number; through: string | null; tavg: number | null; tavgNorm: number | null; rain: number | null; rainNorm: number | null; summer: number; hot: number; frost: number; ice: number }
export interface ClimateReport {
  year: number; running: boolean; through: string | null; expectedDays: number; tempDays: number; rainDays: number; windDays: number; complete: boolean;
  meanTemp: ClimateValue | null; rainSum: ClimateValue | null; counts: Record<CountKey, ClimateValue>; drySpell: ClimateSpell | null;
  extremes: { tmax: ClimateExtreme | null; tmin: ClimateExtreme | null; warmest: ClimateExtreme | null; coldest: ClimateExtreme | null; wettest: ClimateExtreme | null; gust: ClimateExtreme | null };
  months: ClimateMonth[]; cumulative: { day: string; rain: number; norm: number | null }[];
}

/** Höchstens so viel Prozent der Tage dürfen fehlen, damit ein Zeitraum als vollständig gilt. */
export const CLIMATE_MAX_MISSING_SHARE = 0.05;
const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const ok = (v: number | null): v is number => v !== null && Number.isFinite(v);
const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
/** Platz eines Tages in den 365 Bezugswerten; der 29. Februar hat keinen. */
export function normIndex(day: string): number | null {
  const m = Number(day.slice(5, 7)), d = Number(day.slice(8, 10));
  const start = MONTH_START[m - 1];
  if (start === undefined || !(d >= 1 && d <= 31) || (m === 2 && d === 29)) return null;
  return start + d - 1;
}
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/**
 * Bezugswerte einer Station: Der Tagesverlauf der Temperatur wird je Monat so verschoben, dass sein
 * Monatsmittel genau der standortbezogenen Monatsnorm entspricht; Teilmonate bleiben so vergleichbar.
 * Der Tagesverlauf des Niederschlags wird je Monat so gestreckt, dass seine Monatssumme genau der
 * standortbezogenen Monatsnorm entspricht; das Jahr ist die Summe der zwölf Monate.
 * Ohne gültige Stationsnorm gibt es für die jeweilige Grösse keine Norm (nie ein Ersatzwert). Kenntage bleiben.
 */
export function stationNorm(base: ClimateNorm, temp: TempNorm | null): ClimateNorm {
  const { yearTavg: _drop, ...rest } = base;
  const parts = (key: 'tavg' | 'rain') => MONTH_DAYS.map((len, m) => base.days[key].slice(MONTH_START[m] ?? 0, (MONTH_START[m] ?? 0) + len));
  const total = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const valid = temp !== null && temp.months.length === 12 && temp.months.every(Number.isFinite) && Number.isFinite(temp.year) && base.days.tavg.length === 365;
  const tavg = valid ? parts('tavg').flatMap((part, m) => { const shift = (temp.months[m] ?? 0) - total(part) / part.length; return part.map(v => v + shift); }) : [];
  const rm = temp?.rainMonths ?? null, rainParts = base.days.rain.length === 365 ? parts('rain') : null;
  const rainValid = rm !== null && rainParts !== null && rm.length === 12 && rm.every(v => Number.isFinite(v) && v >= 0) && rainParts.every(part => total(part) > 0);
  const rain = rainValid ? rainParts.flatMap((part, m) => { const factor = (rm[m] ?? 0) / total(part); return part.map(v => v * factor); }) : [];
  const days = { ...base.days, tavg, rain };
  return valid ? { ...rest, days, yearTavg: temp.year } : { ...rest, days };
}
const dayNumber = (day: string) => Math.round(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / 86_400_000);

/**
 * Bilanz eines Jahres. `lastDay` ist der letzte abgeschlossene Tag (Zürcher Kalender): liegt er im
 * gewählten Jahr, gilt dieses als laufend und nur der Zeitraum bis dahin als erwartet.
 */
export function climateReport(rows: ClimateDay[], year: number, lastDay: string, norm: ClimateNorm | null): ClimateReport {
  const prefix = `${year}-`;
  const days = rows.filter(r => r.day.startsWith(prefix) && r.day <= lastDay).sort((a, b) => a.day.localeCompare(b.day));
  const running = lastDay.startsWith(prefix) && lastDay < `${year}-12-31`;
  const expectedDays = running ? dayNumber(lastDay) - dayNumber(`${year}-01-01`) + 1 : lastDay < `${year}-01-01` ? 0 : leap(year) ? 366 : 365;
  const n = (key: NormKey, day: string) => { const i = normIndex(day); return norm && i !== null ? norm.days[key][i] ?? null : null; };
  const sum: Record<CountKey, number> = { summer: 0, hot: 0, veryHot: 0, tropical: 0, frost: 0, ice: 0, rainDay: 0, dryDay: 0, gust60: 0, gust75: 0 };
  const ref: Record<NormKey, number> = { tavg: 0, rain: 0, summer: 0, hot: 0, veryHot: 0, tropical: 0, frost: 0, ice: 0, rainDay: 0 };
  const add = (key: NormKey, day: string) => { ref[key] += n(key, day) ?? 0; };
  let tavgSum = 0, tavgDays = 0, tavgRefDays = 0, rainTotal = 0, rainDays = 0, rainRefDays = 0, wetRefDays = 0, tempDays = 0, windDays = 0;
  const ex: ClimateReport['extremes'] = { tmax: null, tmin: null, warmest: null, coldest: null, wettest: null, gust: null };
  const top = (key: keyof ClimateReport['extremes'], value: number, at: string, lower = false) => { const p = ex[key]; if (!p || (lower ? value < p.value : value > p.value)) ex[key] = { value, at }; };
  const months: ClimateMonth[] = Array.from({ length: 12 }, (_, month) => ({ month, days: 0, tempDays: 0, rainDays: 0, through: null, tavg: null, tavgNorm: null, rain: null, rainNorm: null, summer: 0, hot: 0, frost: 0, ice: 0 }));
  const mAcc = months.map(() => ({ t: 0, tn: 0, td: 0, tnd: 0, r: 0, rn: 0, rd: 0, rnd: 0 }));
  const cumulative: ClimateReport['cumulative'] = [];
  let drySpell: ClimateSpell | null = null, run: ClimateSpell | null = null, cumNorm = 0, prev = '';
  for (const r of days) {
    const m = months[Number(r.day.slice(5, 7)) - 1], a = mAcc[Number(r.day.slice(5, 7)) - 1];
    if (!m || !a) continue;
    m.through = r.day;
    if (ok(r.tmax) && ok(r.tmin)) { tempDays++; m.days++; }
    if (ok(r.tmax)) {
      if (r.tmax >= 25) { sum.summer++; m.summer++; } if (r.tmax >= 30) { sum.hot++; m.hot++; } if (r.tmax >= 35) sum.veryHot++; if (r.tmax < 0) { sum.ice++; m.ice++; }
      add('summer', r.day); add('hot', r.day); add('veryHot', r.day); add('ice', r.day);
      top('tmax', r.tmax, r.tmaxAt ?? r.day);
    }
    if (ok(r.tmin)) {
      if (r.tmin >= 20) sum.tropical++; if (r.tmin < 0) { sum.frost++; m.frost++; }
      add('tropical', r.day); add('frost', r.day);
      top('tmin', r.tmin, r.tminAt ?? r.day, true);
    }
    if (ok(r.tavg)) {
      tavgSum += r.tavg; tavgDays++; a.t += r.tavg; a.td++;
      const v = n('tavg', r.day); if (v !== null) { ref.tavg += v; tavgRefDays++; a.tn += v; a.tnd++; }
      top('warmest', r.tavg, r.day); top('coldest', r.tavg, r.day, true);
    }
    if (ok(r.rain) && r.rain >= 0) {
      rainTotal += r.rain; rainDays++; a.r += r.rain; a.rd++;
      const v = n('rain', r.day); if (v !== null) { ref.rain += v; rainRefDays++; a.rn += v; a.rnd++; cumNorm += v; }
      const w = n('rainDay', r.day); if (w !== null) { ref.rainDay += w; wetRefDays++; }
      if (r.rain >= 1) { sum.rainDay++; run = null; } else {
        sum.dryDay++;
        run = run && prev !== '' && dayNumber(r.day) - dayNumber(prev) === 1 ? { days: run.days + 1, from: run.from, to: r.day } : { days: 1, from: r.day, to: r.day };
        if (!drySpell || run.days > drySpell.days) drySpell = run;
      }
      prev = r.day;
      if (r.rain > 0) top('wettest', r.rain, r.day);
      cumulative.push({ day: r.day, rain: Math.round(rainTotal * 10) / 10, norm: norm ? Math.round(cumNorm * 10) / 10 : null });
    } else { run = null; prev = ''; }
    if (ok(r.gust) && r.gust >= 0) { windDays++; if (r.gust >= 60) sum.gust60++; if (r.gust >= 75) sum.gust75++; top('gust', r.gust, r.gustAt ?? r.day); }
  }
  months.forEach((m, i) => {
    const a = mAcc[i]; if (!a) return;
    m.tempDays = a.td; m.rainDays = a.rd;
    if (a.td) m.tavg = a.t / a.td; if (a.tnd) m.tavgNorm = a.tn / a.tnd;
    if (a.rd) m.rain = a.r; if (a.rnd) m.rainNorm = a.rn;
  });
  const has = norm !== null;
  const value = (key: CountKey): ClimateValue => ({ value: sum[key], norm: !has ? null : key === 'dryDay' ? wetRefDays - ref.rainDay : key === 'gust60' || key === 'gust75' ? null : ref[key] });
  const counts = Object.fromEntries(COUNT_KEYS.map(key => [key, value(key)])) as Record<CountKey, ClimateValue>;
  return {
    year, running, through: days.at(-1)?.day ?? null, expectedDays, tempDays, rainDays, windDays,
    complete: expectedDays > 0 && tempDays >= expectedDays * (1 - CLIMATE_MAX_MISSING_SHARE),
    meanTemp: tavgDays ? { value: tavgSum / tavgDays, norm: !tavgRefDays ? null : !running && tavgRefDays === 365 && norm?.yearTavg !== undefined ? norm.yearTavg : ref.tavg / tavgRefDays } : null,
    rainSum: rainDays ? { value: rainTotal, norm: rainRefDays ? ref.rain : null } : null,
    counts, drySpell, extremes: ex, months: months.filter(m => m.days > 0 || m.tavg !== null || m.rain !== null), cumulative,
  };
}

/** Ein Satz zum Jahr; nur mit Bezugswerten, genügend Tagen und vollständigem Zeitraum. */
export function climateSummary(r: ClimateReport): string | null {
  const t = r.meanTemp;
  if (!t || t.norm === null || !r.complete || r.tempDays < 30) return null;
  const d = t.value - t.norm;
  const warm = d >= 1.5 ? 'deutlich überdurchschnittlich warm' : d >= 0.5 ? 'überdurchschnittlich warm' : d <= -1.5 ? 'deutlich kühler als üblich' : d <= -0.5 ? 'kühler als üblich' : 'durchschnittlich temperiert';
  const parts: string[] = [];
  const many = (v: ClimateValue, name: string) => { if (v.norm === null) return; if (v.value - v.norm >= 5 && v.value >= v.norm * 1.25) parts.push(`vielen ${name}`); else if (v.norm - v.value >= 5 && v.value <= v.norm * 0.75) parts.push(`wenigen ${name}`); };
  many(r.counts.summer, 'Sommertagen'); many(r.counts.frost, 'Frosttagen');
  const rain = r.rainSum && r.rainSum.norm ? r.rainSum.value / r.rainSum.norm : null;
  const wet = rain === null || r.rainDays < r.expectedDays * (1 - CLIMATE_MAX_MISSING_SHARE) ? '' : rain >= 1.15 ? ' Es fiel mehr Niederschlag als üblich.' : rain <= 0.85 ? ' Es fiel weniger Niederschlag als üblich.' : ' Die Niederschlagsmenge lag im üblichen Bereich.';
  const lead = r.running ? 'Das bisherige Jahr war' : `Das Jahr ${r.year} war`;
  return `${lead} ${warm}${parts.length ? `, mit ${parts.join(' und ')}` : ''}.${wet}`;
}

/** Gemeinsame Skala einer Balkengruppe: alle Kenntage teilen ein Maximum, damit die Balkenlängen untereinander vergleichbar sind. */
export function countScale(values: ClimateValue[]): number {
  return Math.max(1, ...values.flatMap(v => [v.value, v.norm ?? 0])) * 1.08;
}
/** Abweichung in ganzen Tagen gegenüber dem gerundeten langjährigen Schnitt; ohne Bezug null. */
export function countDeviation(v: ClimateValue): number | null {
  return v.norm === null ? null : v.value - Math.round(v.norm);
}

export type HighlightCount = 'summer' | 'hot' | 'veryHot' | 'tropical' | 'frost' | 'ice' | 'rainDay';
export type ClimateHighlight =
  | { kind: 'count'; key: HighlightCount; value: number; norm: number; diff: number; score: number }
  | { kind: 'monthTemp'; month: number; value: number; norm: number; diff: number; score: number }
  | { kind: 'monthRain'; month: number; value: number; norm: number; ratio: number; score: number };
const HIGHLIGHT_COUNTS: readonly HighlightCount[] = ['summer', 'hot', 'veryHot', 'tropical', 'frost', 'ice', 'rainDay'];
/**
 * Die auffälligsten Abweichungen eines Stationsjahres vom langjährigen Schnitt, stärkste zuerst.
 * Nur aus vorhandenen Messwerten und Bezugswerten; ein unauffälliges Jahr liefert eine leere Liste.
 */
export function climateHighlights(r: ClimateReport, limit = 4): ClimateHighlight[] {
  const out: ClimateHighlight[] = [];
  for (const key of HIGHLIGHT_COUNTS) {
    const v = r.counts[key], enough = key === 'rainDay' ? r.rainDays >= 30 : r.tempDays >= 30;
    if (v.norm === null || !enough) continue;
    const norm = Math.round(v.norm), diff = v.value - norm;
    if (v.norm < 0.5 && v.value >= 1) out.push({ kind: 'count', key, value: v.value, norm, diff, score: 1.5 + v.value / 2 });
    else if (Math.abs(diff) >= 5 && (v.value >= v.norm * 1.3 || v.value <= v.norm * 0.7)) out.push({ kind: 'count', key, value: v.value, norm, diff, score: Math.abs(diff) / Math.max(4, v.norm * 0.2) });
  }
  let warm: ClimateMonth | null = null, cold: ClimateMonth | null = null, wet: ClimateMonth | null = null, dry: ClimateMonth | null = null;
  const dev = (m: ClimateMonth) => (m.tavg ?? 0) - (m.tavgNorm ?? 0), ratio = (m: ClimateMonth) => (m.rain ?? 0) / (m.rainNorm ?? 1);
  for (const m of r.months) {
    if (m.tavg !== null && m.tavgNorm !== null && m.days >= 20) { if (!warm || dev(m) > dev(warm)) warm = m; if (!cold || dev(m) < dev(cold)) cold = m; }
    if (m.rain !== null && m.rainNorm !== null && m.rainNorm >= 20) { if (!wet || ratio(m) > ratio(wet)) wet = m; if (!dry || ratio(m) < ratio(dry)) dry = m; }
  }
  for (const m of [warm, cold]) if (m && m.tavg !== null && m.tavgNorm !== null && Math.abs(dev(m)) >= 2 && (m === warm ? dev(m) > 0 : dev(m) < 0)) out.push({ kind: 'monthTemp', month: m.month, value: m.tavg, norm: m.tavgNorm, diff: dev(m), score: Math.abs(dev(m)) / 1.2 });
  for (const m of [wet, dry]) if (m && m.rain !== null && m.rainNorm !== null && (m === wet ? ratio(m) >= 1.6 : ratio(m) <= 0.4)) out.push({ kind: 'monthRain', month: m.month, value: m.rain, norm: m.rainNorm, ratio: ratio(m), score: Math.abs(ratio(m) - 1) / 0.35 });
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}
