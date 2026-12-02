import { describe, expect, it } from 'vitest';
import { archiveCounts, countable, histPercentile, longTermReady, pool, series, versionList, type TermRow, type Validation } from './front-quality';

const V = '2.0+abc';
function validation(refHit: number, nRef: number, ownHit: number, nOwn: number, extra: Partial<Validation> = {}): Validation {
  const tol = { ref_hit: refHit, own_hit: ownHit, ref_systems_found: 1, own_systems_matched: 1, resolved: true };
  const type = { ref: nRef, ref_hit: refHit, ref_hit_same_type: refHit / 2, own: nOwn, own_hit: ownHit };
  const none = { ref: 0, ref_hit: 0, ref_hit_same_type: 0, own: 0, own_hit: 0 };
  const hist = new Array<number>(20).fill(0); hist[4] = refHit;
  return {
    n_ref: nRef, n_own: nOwn, ref_systems: 2, own_systems: 2, ref_uncertainty_km: 21,
    tol: { '50': { ...tol, ref_hit: 0, own_hit: 0 }, '100': tol, '150': tol, '200': tol },
    by_type: { cold: { '200': type }, warm: { '200': none }, stationary: { '200': none }, occluded: { '200': none } },
    hist, confusion: { 'cold>cold': refHit / 2, 'cold>stationary': refHit / 2, 'cold>none': nRef - refHit },
    type_agreement: { same: refHit / 2, matched: refHit }, false: { displaced_km: 100, weak_km: 50, none_km: 25, count: 3 },
    occlusion: { ref: 10, candidates: 4, ref_near_candidate: 5, candidates_near_ref: 1 },
    temporal: { new_ref: 10, new_ref_hit: 5, old_ref: 90, old_ref_hit: 81, own_unmatched: 20, own_lingering: 5 }, ...extra,
  };
}
function row(term: string, v: Validation | null, regime = 1, role: 'calibration' | 'validation' = 'calibration', over: Partial<TermRow> = {}): TermRow {
  return {
    term, valid: '', chart: { issued: '', georef: { usable: true, agreement: 0.95, shift_km: 0, reason: null }, uncertainty_km: 21, points: 900 },
    model: { now: { run: term, step: 0 }, earlier: { run: term, step: 3 }, before: { run: term, step: 0 } },
    regime: { id: regime, role, type: regime % 2 ? 'West, zyklonal' : 'Nord, antizyklonal', anchor: term, corr: null },
    results: { [V]: { computed_at: '', fronts: {}, temporal_inputs: ['-3h', '-6h'], validation: v } }, ...over,
  };
}

describe('Frontenarchiv auswerten', () => {
  it('fasst Termine über Zählwerte zusammen, nicht über gemittelte Prozentwerte', () => {
    // 90 von 100 und 0 von 900 ergeben 9 %, nicht (90 % + 0 %) / 2.
    const p = pool([row('2026120100', validation(90, 100, 50, 100)), row('2026120106', validation(0, 900, 50, 100))], V, 200);
    expect(p.recall).toBeCloseTo(0.09, 6);
    expect(p.precision).toBeCloseTo(0.5, 6);
    expect(p.falseShare).toBeCloseTo(0.5, 6);
    expect(p.f1).toBeCloseTo((2 * 0.5 * 0.09) / 0.59, 6);
    expect(p.terms).toBe(2);
  });

  it('rechnet jede Toleranz für sich', () => {
    const rows = [row('2026120100', validation(80, 100, 60, 100))];
    expect(pool(rows, V, 50).recall).toBe(0);
    expect(pool(rows, V, 200).recall).toBeCloseTo(0.8, 6);
  });

  it('hält Kalibrierung und unabhängige Prüfung getrennt', () => {
    const rows = [row('2026120100', validation(90, 100, 90, 100), 1, 'calibration'), row('2026120300', validation(40, 100, 40, 100), 2, 'validation')];
    expect(pool(rows, V, 200, 'calibration').recall).toBeCloseTo(0.9, 6);
    expect(pool(rows, V, 200, 'validation').recall).toBeCloseTo(0.4, 6);
    expect(pool(rows, V, 200, 'validation').regimes).toBe(1);
    expect(pool(rows, V, 200).regimes).toBe(2);
  });

  it('zählt keine Termine ohne brauchbare Referenz, ohne Modellanalyse oder ohne Vorzeiten', () => {
    const good = validation(50, 100, 50, 100);
    const badChart = row('2026120100', good, 1, 'calibration', { chart: { issued: '', georef: { usable: false, agreement: 0.5, shift_km: null, reason: 'x' }, uncertainty_km: null, points: 0 } });
    const forecast = row('2026120106', good, 1, 'calibration', { model: { now: { run: '2026120100', step: 6 }, earlier: null, before: null } });
    const noHistory = row('2026120112', good);
    noHistory.results[V]!.temporal_inputs = [];
    const otherVersion = row('2026120118', good);
    expect([badChart, forecast, noHistory].map((r) => countable(r, V))).toEqual([null, null, null]);
    expect(countable(otherVersion, '1.0+x')).toBeNull();
    expect(pool([badChart, forecast, noHistory, row('2026120200', good)], V, 200).terms).toBe(1);
  });

  it('liest Median und Perzentile aus dem Histogramm der Lageabweichungen', () => {
    const hist = new Array<number>(20).fill(0); hist[0] = 50; hist[10] = 50;
    expect(histPercentile(hist, 0.5)).toBeCloseTo(10, 6);
    expect(histPercentile(hist, 0.9)).toBeCloseTo(108, 6);
    expect(histPercentile(new Array<number>(20).fill(0), 0.5)).toBeNull();
    expect(pool([row('2026120100', validation(80, 100, 60, 100))], V, 200).median).toBeCloseTo(45, 6);
  });

  it('summiert Verwechslungsmatrix, Typtreffer, Zeitprüfung und Okklusionskandidaten', () => {
    const p = pool([row('2026120100', validation(80, 100, 60, 100)), row('2026120106', validation(80, 100, 60, 100))], V, 200);
    expect(p.confusion).toEqual({ 'cold>cold': 80, 'cold>stationary': 80, 'cold>none': 40 });
    expect(p.typeAccuracy).toBeCloseTo(0.5, 6);
    expect(p.byType.cold.recall).toBeCloseTo(0.8, 6);
    expect(p.byType.cold.sameType).toBeCloseTo(0.5, 6);
    expect(p.byType.warm.recall).toBeNull();
    expect(p.temporal).toEqual({ newRecall: 0.5, oldRecall: 0.9, lingering: 0.25, newRef: 20 });
    expect(p.occlusion).toEqual({ recall: 0.5, precision: 0.25, ref: 20, candidates: 8 });
    expect(p.falseKm).toEqual({ displaced: 200, weak: 100, none: 50 });
  });

  it('meldet die Langzeitprüfung erst mit 30 Tagen, 120 Terminen und genügend Wetterlagen als belastbar', () => {
    const few = [row('2026120100', validation(80, 100, 60, 100)), row('2026120106', validation(80, 100, 60, 100), 2, 'validation')];
    expect(longTermReady(few, V)).toBe(false);
    const many: TermRow[] = [];
    for (let day = 0; day < 30; day++) for (const hour of ['00', '06', '12', '18']) {
      const d = new Date(Date.UTC(2026, 11, 1 + day));
      const regime = Math.floor(day / 3) + 1;
      many.push(row(`${d.toISOString().slice(0, 10).replace(/-/g, '')}${hour}`, validation(80, 100, 60, 100), regime, regime % 2 ? 'calibration' : 'validation'));
    }
    expect(archiveCounts(many)).toMatchObject({ charts: 120, days: 30, regimes: 10 });
    expect(longTermReady(many, V)).toBe(true);
    expect(longTermReady(many.map((r) => ({ ...r, regime: { ...r.regime!, id: 1, role: 'calibration' as const } })), V)).toBe(false);
  });

  it('liefert die Zeitreihe je Termin und die Versionen neueste zuerst', () => {
    const s = series([row('2026120100', validation(80, 100, 60, 100)), row('2026120106', null)], V, 200);
    expect(s).toEqual([{ term: '2026120100', role: 'calibration', recall: 0.8, precision: 0.6, median: 45 }]);
    expect(versionList({ a: { first_seen: '2026-12-01' }, b: { first_seen: '2026-12-05' } })).toEqual(['b', 'a']);
  });
});

describe('Qualitätsdashboard mit echtem Archivstand', () => {
  it('zeigt Archivumfang, Kennzahlen und den Hinweis auf die fehlende Langzeitprüfung', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { createElement } = await import('react');
    const { FrontQualityView } = await import('@/components/admin/front-quality-view');
    const fixture = (await import('./front-quality.fixture.json')).default as unknown as { updated: string; versions: Record<string, { first_seen: string }>; terms: TermRow[] };
    const version = Object.keys(fixture.versions)[0]!;
    const all = pool(fixture.terms, version, 200);
    // Sieben DWD-Karten, drei mit Modellfeldern; die erste ohne Vorzeiten zählt nicht.
    expect(archiveCounts(fixture.terms)).toMatchObject({ charts: 7, usable: 7, withModel: 3 });
    expect(all.terms).toBe(2);
    expect(longTermReady(fixture.terms, version)).toBe(false);
    const html = renderToStaticMarkup(createElement(FrontQualityView, {
      data: { index: { ...fixture, total: fixture.terms.length }, archive: null, map: null, runs: { map: null, archive: null }, storage: null, config: { days: { model: 60, debug: 60, reference: 90, geojson: 365 }, budget_gb: 3, protected_gb: 0.5, protected_regimes: [1] } },
    }));
    expect(html).toContain('im Aufbau');
    expect(html).toContain('keine Langzeitprüfung');
    expect(html).toContain(`${Math.round((all.recall ?? 0) * 100)} %`);
    expect(html).toContain('Verwechslungsmatrix');
    expect(html).toContain('keine Modellfelder mehr');
    expect(html).toContain('Vorzeiten fehlen');
    expect(html).toContain('geschützt');
  });
});
