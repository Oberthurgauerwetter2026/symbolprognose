import { rateRain, rateTemperature } from './climate-appearance';

export interface ClimateYearPoint {
  year: number;
  running: boolean;
  through: string | null;
  tempDev: number | null;
  meanTemp: number | null;
  tempNorm: number | null;
  rainRatio: number | null;
  rainSum: number | null;
  rainNorm: number | null;
  stations: number;
  tempStations: number;
  rainStations: number;
}

export interface ClimateYearsSeries {
  id: string;
  name: string;
  years: ClimateYearPoint[];
}

export interface ClimateYearsData {
  failed: boolean;
  through: string | null;
  region: ClimateYearPoint[];
  stations: ClimateYearsSeries[];
}

export function yearPointSelectable(point: ClimateYearPoint | undefined): boolean {
  return point !== undefined && (point.tempDev !== null || point.rainRatio !== null);
}

/** Achsenbeschriftung: bei kurzen Reihen jedes Jahr, bei langen nur noch jedes fünfte oder zehnte. */
export function yearLabelStride(count: number): number {
  return count <= 20 ? 1 : count <= 40 ? 5 : 10;
}

/** Sichtbarer Ausschnitt einer Jahresreihe; bei langen Reihen auf Wunsch nur die letzten Jahre. */
export function recentYearWindow<T>(points: T[], span: 'all' | 'recent', limit = 20): T[] {
  return span === 'recent' && points.length > limit ? points.slice(-limit) : points;
}

/**
 * Unter den Balken beschriftete Jahre: bei kurzen Reihen jedes, bei langen nur die vollen Zehner-
 * oder Fünferschritte. Das letzte Jahr bleibt bei langen Reihen ohne Zahl, weil seine Beschriftung
 * über den rechten Rand laufen würde; es ist ohnehin als laufendes Jahr markiert.
 */
export function showYearLabel(year: number, stride: number, lastYear: number | null): boolean {
  return stride <= 1 || (year !== lastYear && year % stride === 0);
}

export interface YearComparisonSummary {
  year: number;
  running: boolean;
  through: string | null;
  tempLine: string | null;
  rainLine: string | null;
}

const fmtNum = (v: number, digits = 0) => {
  const fixed = Math.abs(v).toFixed(digits), [int = '0', frac] = fixed.split('.');
  return `${v < 0 && Number(fixed) !== 0 ? '−' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, '’')}${frac ? `,${frac}` : ''}`;
};
const fmtSigned = (v: number, digits = 0) => Number(Math.abs(v).toFixed(digits)) === 0 ? '±0' : `${v > 0 ? '+' : ''}${fmtNum(v, digits)}`;

/** Ordnet das gewählte Jahr innerhalb der auswertbaren Jahre einer Reihe sachlich ein. */
export function summarizeYearInSeries(points: ClimateYearPoint[], year: number, scopeName: string): YearComparisonSummary | null {
  const current = points.find(p => p.year === year);
  if (!current || !yearPointSelectable(current)) return null;

  let tempLine: string | null = null;
  if (current.tempDev !== null) {
    const valid = points.filter((p): p is ClimateYearPoint & { tempDev: number } => p.tempDev !== null);
    const firstYear = valid.reduce((min, p) => Math.min(min, p.year), current.year);
    const value = `${scopeName}: ${fmtSigned(current.tempDev, 1)} °C`;
    if (valid.length >= 2) {
      const warmRank = valid.filter(p => p.tempDev > current.tempDev!).length + 1;
      const coolRank = valid.filter(p => p.tempDev < current.tempDev!).length + 1;
      if (warmRank === 1) tempLine = `Wärmstes Jahr seit ${firstYear} (${value})`;
      else if (coolRank === 1) tempLine = `Kühlstes Jahr seit ${firstYear} (${value})`;
      else if (warmRank <= coolRank) tempLine = `${warmRank}.-wärmstes Jahr seit ${firstYear} (${value})`;
      else tempLine = `${coolRank}.-kühlstes Jahr seit ${firstYear} (${value})`;
    } else {
      tempLine = `${rateTemperature(current.tempDev).label} (${value})`;
    }
  }

  let rainLine: string | null = null;
  if (current.rainRatio !== null) {
    const valid = points.filter((p): p is ClimateYearPoint & { rainRatio: number } => p.rainRatio !== null);
    const firstYear = valid.reduce((min, p) => Math.min(min, p.year), current.year);
    const pct = `${fmtNum(current.rainRatio * 100)} % vom Soll`;
    const wetRank = valid.filter(p => p.rainRatio > current.rainRatio!).length + 1;
    const dryRank = valid.filter(p => p.rainRatio < current.rainRatio!).length + 1;
    if (valid.length >= 2 && wetRank === 1) rainLine = `Nassestes Jahr seit ${firstYear} (${pct})`;
    else if (valid.length >= 2 && dryRank === 1) rainLine = `Trockenstes Jahr seit ${firstYear} (${pct})`;
    else rainLine = `${rateRain(current.rainRatio).label} (${pct})`;
  }

  return { year: current.year, running: current.running, through: current.through, tempLine, rainLine };
}

/** Kompakter Transparenz-Hinweis, wenn frühe Jahre weniger Stationen aufweisen als spätere. */
export function regionCoverageNote(points: ClimateYearPoint[]): string | null {
  const active = points.filter(p => p.stations > 0);
  if (active.length < 2) return null;
  const maxStations = Math.max(...active.map(p => p.stations));
  const minStations = Math.min(...active.map(p => p.stations));
  if (maxStations === minStations) return null;
  const firstMax = active.find(p => p.stations === maxStations)?.year;
  const sparse = active.filter(p => p.tempDev === null && p.rainRatio === null).map(p => p.year);
  const parts: string[] = [];
  if (sparse.length > 0) parts.push(`${sparse.join(', ')} unter 3 vollständigen Stationen (keine Regionswertung)`);
  const early = active.filter(p => firstMax !== undefined && p.year < firstMax && (p.tempDev !== null || p.rainRatio !== null));
  if (early.length > 0 && firstMax !== undefined) {
    const lo = Math.min(...early.map(p => p.stations)), hi = Math.max(...early.map(p => p.stations));
    const range = early[0]!.year === early.at(-1)!.year ? `${early[0]!.year}` : `${early[0]!.year}–${early.at(-1)!.year}`;
    parts.push(`${range} mit ${lo === hi ? lo : `${lo}–${hi}`} Stationen, ab ${firstMax} mit ${maxStations} Stationen`);
  } else if (firstMax !== undefined) {
    parts.push(`ab ${firstMax} mit ${maxStations} Stationen`);
  }
  return parts.length ? `Hinweis: ${parts.join('; ')}.` : null;
}