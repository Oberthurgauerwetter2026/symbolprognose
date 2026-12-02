/**
 * Auswertung des Frontenarchivs (pressure-map-generator/front_archive.py) für das
 * interne Qualitätsdashboard. Termine werden über Zählwerte zusammengefasst, nie
 * über gemittelte Prozentwerte, damit lange und kurze Fronten richtig gewichtet sind.
 */

export const TOLERANCES = [50, 100, 150, 200] as const;
export type Tolerance = (typeof TOLERANCES)[number];
export const FRONT_TYPES = ['cold', 'warm', 'stationary', 'occluded'] as const;
export type FrontType = (typeof FRONT_TYPES)[number];
export const TYPE_LABEL: Record<FrontType | 'none', string> = { cold: 'Kaltfront', warm: 'Warmfront', stationary: 'Stationär', occluded: 'Okklusion', none: 'keine' };
export type Role = 'calibration' | 'validation';
const HIST_KM = 10;

interface TolCounts { ref_hit: number; own_hit: number; ref_systems_found: number; own_systems_matched: number; resolved: boolean | null }
interface TypeCounts { ref: number; ref_hit: number; ref_hit_same_type: number; own: number; own_hit: number }
export interface Validation {
  n_ref: number; n_own: number; ref_systems: number; own_systems: number; ref_uncertainty_km: number | null;
  tol: Record<string, TolCounts>;
  by_type: Record<string, Record<string, TypeCounts>>;
  hist: number[];
  confusion: Record<string, number>;
  type_agreement: { same: number; matched: number };
  false: { displaced_km: number; weak_km: number; none_km: number; count: number };
  occlusion: { ref: number; candidates: number; ref_near_candidate: number; candidates_near_ref: number };
  temporal: { new_ref: number; new_ref_hit: number; old_ref: number; old_ref_hit: number; own_unmatched: number; own_lingering: number } | null;
}
export interface TermResult { computed_at: string; fronts: Record<string, number>; temporal_inputs: string[]; validation: Validation | null }
export interface TermRow {
  term: string; valid: string;
  chart: { issued: string; georef: { usable: boolean; agreement: number | null; shift_km: number | null; reason: string | null }; uncertainty_km: number | null; points: number };
  model: { now: { run: string; step: number } | null; earlier: { run: string; step: number } | null; before: { run: string; step: number } | null } | null;
  regime?: { id: number; role: Role; type: string; anchor: string; corr: number | null };
  results: Record<string, TermResult>;
  /** Was die Speicherbereinigung von diesem Termin noch aufbewahrt (fehlt vor der ersten Bereinigung). */
  kept?: { model: boolean; debug: boolean; reference: boolean; geojson: boolean };
  protected?: boolean;
}

/** Zählt nur, wenn Referenz brauchbar ist und die Analyse wie im Betrieb lief (Modellanalyse, beide Vorzeiten). */
export function countable(row: TermRow, version: string): Validation | null {
  const result = row.results[version];
  if (!result?.validation || !row.chart.georef.usable || !row.model?.now) return null;
  if (row.model.now.step !== 0 || result.temporal_inputs.length < 2) return null;
  return result.validation;
}

export const ratio = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);
export function f1(precision: number | null, recall: number | null): number | null {
  if (precision === null || recall === null) return null;
  return precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
}

/** Perzentil aus dem Histogramm der Lageabweichungen (10-km-Klassen), linear innerhalb der Klasse. */
export function histPercentile(hist: number[], q: number): number | null {
  const total = hist.reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  const target = q * total;
  let seen = 0;
  for (let i = 0; i < hist.length; i++) {
    const n = hist[i] ?? 0;
    if (n > 0 && seen + n >= target) return (i + (target - seen) / n) * HIST_KM;
    seen += n;
  }
  return hist.length * HIST_KM;
}

export interface Pool {
  terms: number; regimes: number; regimeTypes: number;
  recall: number | null; precision: number | null; f1: number | null; falseShare: number | null;
  systemRecall: number | null; systemPrecision: number | null;
  refPoints: number; ownKm: number; resolved: boolean;
  median: number | null; p90: number | null; p95: number | null;
  typeAccuracy: number | null;
  byType: Record<FrontType, { recall: number | null; sameType: number | null; precision: number | null; ref: number; own: number }>;
  confusion: Record<string, number>;
  falseKm: { displaced: number; weak: number; none: number };
  temporal: { newRecall: number | null; oldRecall: number | null; lingering: number | null; newRef: number };
  occlusion: { recall: number | null; precision: number | null; ref: number; candidates: number };
}

export function pool(rows: TermRow[], version: string, tol: Tolerance, role?: Role): Pool {
  const key = String(tol);
  let terms = 0, nRef = 0, nOwn = 0, hitRef = 0, hitOwn = 0, sysRef = 0, sysOwn = 0, sysFound = 0, sysReal = 0, same = 0, matched = 0, resolved = true;
  const hist: number[] = new Array<number>(20).fill(0);
  const confusion: Record<string, number> = {};
  const types = Object.fromEntries(FRONT_TYPES.map((t) => [t, { ref: 0, ref_hit: 0, ref_hit_same_type: 0, own: 0, own_hit: 0 }])) as Record<FrontType, TypeCounts>;
  const falseKm = { displaced: 0, weak: 0, none: 0 };
  const time = { new_ref: 0, new_ref_hit: 0, old_ref: 0, old_ref_hit: 0, own_unmatched: 0, own_lingering: 0 };
  const occ = { ref: 0, candidates: 0, ref_near_candidate: 0, candidates_near_ref: 0 };
  const regimes = new Set<number>(), regimeTypes = new Set<string>();
  for (const row of rows) {
    const v = countable(row, version);
    if (!v || (role && row.regime?.role !== role)) continue;
    const t = v.tol[key];
    if (!t) continue;
    terms++;
    if (row.regime) { regimes.add(row.regime.id); regimeTypes.add(row.regime.type); }
    nRef += v.n_ref; nOwn += v.n_own; hitRef += t.ref_hit; hitOwn += t.own_hit;
    sysRef += v.ref_systems; sysOwn += v.own_systems; sysFound += t.ref_systems_found; sysReal += t.own_systems_matched;
    if (t.resolved === false) resolved = false;
    v.hist.forEach((n, i) => { hist[i] = (hist[i] ?? 0) + n; });
    for (const [k, n] of Object.entries(v.confusion)) confusion[k] = (confusion[k] ?? 0) + n;
    same += v.type_agreement.same; matched += v.type_agreement.matched;
    for (const type of FRONT_TYPES) {
      const c = v.by_type[type]?.[key];
      if (!c) continue;
      const sum = types[type];
      sum.ref += c.ref; sum.ref_hit += c.ref_hit; sum.ref_hit_same_type += c.ref_hit_same_type; sum.own += c.own; sum.own_hit += c.own_hit;
    }
    falseKm.displaced += v.false.displaced_km; falseKm.weak += v.false.weak_km; falseKm.none += v.false.none_km;
    if (v.temporal) for (const k of Object.keys(time) as (keyof typeof time)[]) time[k] += v.temporal[k];
    for (const k of Object.keys(occ) as (keyof typeof occ)[]) occ[k] += v.occlusion[k];
  }
  const recall = ratio(hitRef, nRef), precision = ratio(hitOwn, nOwn);
  return {
    terms, regimes: regimes.size, regimeTypes: regimeTypes.size, recall, precision, f1: f1(precision, recall),
    falseShare: precision === null ? null : 1 - precision,
    systemRecall: ratio(sysFound, sysRef), systemPrecision: ratio(sysReal, sysOwn),
    refPoints: nRef, ownKm: nOwn * 25, resolved,
    median: histPercentile(hist, 0.5), p90: histPercentile(hist, 0.9), p95: histPercentile(hist, 0.95),
    typeAccuracy: ratio(same, matched),
    byType: Object.fromEntries(FRONT_TYPES.map((t) => [t, {
      recall: ratio(types[t].ref_hit, types[t].ref), sameType: ratio(types[t].ref_hit_same_type, types[t].ref_hit),
      precision: ratio(types[t].own_hit, types[t].own), ref: types[t].ref, own: types[t].own,
    }])) as Pool['byType'],
    confusion, falseKm,
    temporal: { newRecall: ratio(time.new_ref_hit, time.new_ref), oldRecall: ratio(time.old_ref_hit, time.old_ref), lingering: ratio(time.own_lingering, time.own_unmatched), newRef: time.new_ref },
    occlusion: { recall: ratio(occ.ref_near_candidate, occ.ref), precision: ratio(occ.candidates_near_ref, occ.candidates), ref: occ.ref, candidates: occ.candidates },
  };
}

export interface SeriesPoint { term: string; role: Role | null; recall: number | null; precision: number | null; median: number | null }
/** Kennzahlen je Termin, älteste zuerst. */
export function series(rows: TermRow[], version: string, tol: Tolerance): SeriesPoint[] {
  return rows.flatMap((row) => {
    const v = countable(row, version);
    const t = v?.tol[String(tol)];
    if (!v || !t) return [];
    return [{ term: row.term, role: row.regime?.role ?? null, recall: ratio(t.ref_hit, v.n_ref), precision: ratio(t.own_hit, v.n_own), median: histPercentile(v.hist, 0.5) }];
  });
}

/** Versionen, neueste zuerst nach erstem Auftreten im Archiv. */
export function versionList(versions: Record<string, { first_seen: string }>): string[] {
  return Object.keys(versions).sort((a, b) => (versions[b]?.first_seen ?? '').localeCompare(versions[a]?.first_seen ?? ''));
}

export function archiveCounts(rows: TermRow[]) {
  const days = new Set(rows.map((r) => r.term.slice(0, 8)));
  return {
    charts: rows.length, usable: rows.filter((r) => r.chart.georef.usable).length, withModel: rows.filter((r) => r.model?.now).length,
    days: days.size, first: rows[0]?.term ?? null, last: rows.at(-1)?.term ?? null,
    regimes: new Set(rows.flatMap((r) => (r.regime ? [r.regime.id] : []))).size,
  };
}

/** Mindestumfang, ab dem die unabhängige Prüfung als belastbar gilt (30 Tage, vier Analysen pro Tag). */
export const TARGET = { days: 30, terms: 120, regimes: 8 } as const;
export function longTermReady(rows: TermRow[], version: string): boolean {
  const c = archiveCounts(rows);
  const check = pool(rows, version, 200, 'validation'), fit = pool(rows, version, 200, 'calibration');
  return c.days >= TARGET.days && check.terms + fit.terms >= TARGET.terms && check.regimes + fit.regimes >= TARGET.regimes && check.regimes >= 3;
}

export const termLabel = (term: string) => `${term.slice(6, 8)}.${term.slice(4, 6)}.${term.slice(0, 4)} ${term.slice(8, 10)} UTC`;
