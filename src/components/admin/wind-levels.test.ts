import { describe, expect, it } from 'vitest';
import type { AirLevel } from '@/lib/atmosphere';
import { windBetween, windRows, windSteps, zoomWindow, type WindRow } from './wind-levels';

const row = (ws: number | null, wd: number | null, at: number): WindRow => ({ key: String(ws), title: '', height: '', ws, wd, at, p: 0 });

describe('windBetween', () => {
  it('gives each level its own wind at the centre of its band', () => {
    const rows = [row(80, 270, 0.5), row(20, 180, 1.5)];
    const top = windBetween(rows, 0.5)!, bottom = windBetween(rows, 1.5)!;
    expect(top.e).toBeCloseTo(80); expect(top.n).toBeCloseTo(0); expect(top.speed).toBeCloseTo(80);
    expect(bottom.e).toBeCloseTo(0); expect(bottom.n).toBeCloseTo(20);
  });
  it('blends components between two levels and holds the outermost level beyond them', () => {
    const rows = [row(80, 270, 0.5), row(20, 180, 1.5)], mid = windBetween(rows, 1)!;
    expect(mid.e).toBeCloseTo(40); expect(mid.n).toBeCloseTo(10);
    expect(windBetween(rows, 0)!.speed).toBeCloseTo(80);
    expect(windBetween(rows, 2)!.speed).toBeCloseTo(20);
  });
  it('uses the neighbour for a level without wind and reports none when nothing is known', () => {
    expect(windBetween([row(null, null, 0.5), row(30, 90, 1.5)], 0.6)!.e).toBeCloseTo(-30);
    expect(windBetween([row(null, null, 0.5)], 0.5)).toBeNull();
    expect(windBetween([], 0.5)).toBeNull();
  });
  it('takes a level between two main rows into account', () => {
    const rows = [row(10, 270, 0.5), row(50, 270, 1.2), row(20, 270, 1.5)];
    expect(windBetween(rows, 1.2)!.speed).toBeCloseTo(50);
    expect(windBetween(rows, 0.85)!.speed).toBeCloseTo(30);
  });
});

describe('windRows', () => {
  const level = (p: number, z: number, ws: number): AirLevel => ({ p, z, t: 0, rh: 50, ws, wd: 270 });
  const profile = [level(965, 440, 5), level(950, 560, 8), level(925, 780, 12), level(900, 1000, 15), level(850, 1460, 20), level(800, 1950, 26), level(700, 3010, 40)];
  it('spaces ground and main levels evenly from the top and places the others between them by log-pressure', () => {
    const rows = windRows(profile, true);
    expect(rows.filter(r => !r.minor).map(r => [r.key, r.at])).toEqual([['700', 0.5], ['850', 1.5], ['925', 2.5], ['boden', 3.5]]);
    expect(rows.map(r => r.key)).toEqual(['700', '800', '850', '900', '925', '950', 'boden']);
    const at800 = rows.find(r => r.key === '800')!;
    expect(at800.minor).toBe(true);
    expect(at800.at).toBeCloseTo(0.5 + Math.log(800 / 700) / Math.log(850 / 700));
    expect(windBetween(rows, at800.at)!.speed).toBeCloseTo(26);
  });
  it('leaves out a level outside the main rows', () => {
    expect(windRows(profile.slice(1), false).map(r => r.key)).toEqual(['700', '800', '850', '900', '925']);
  });
});

describe('zoomWindow', () => {
  it('keeps the pointed height still and never leaves the column', () => {
    const w = zoomWindow({ top: 0, span: 9 }, 9, 3, 0.75);
    expect(w.span).toBeCloseTo(3);
    expect(w.top + 0.75 * w.span).toBeCloseTo(6.75);
    expect(zoomWindow(w, 9, 3, 1).top + zoomWindow(w, 9, 3, 1).span).toBeCloseTo(w.top + w.span);
    expect(zoomWindow(w, 9, 0.01, 0.2)).toEqual({ top: 0, span: 9 });
    expect(zoomWindow(w, 9, 1000, 0.5).span).toBeCloseTo(9 / 8);
  });
});

describe('windSteps', () => {
  const at = (p: number, pos: number): WindRow => ({ key: String(p), title: '', height: '', ws: 10, wd: 270, at: pos, p });
  it('adds interpolated pressures only where neighbouring levels are far enough apart', () => {
    const rows = [at(700, 0.5), at(800, 1.19), at(850, 1.5)];
    expect(windSteps(rows, { top: 0, span: 2 }, 0.5)).toEqual([]);
    const steps = windSteps(rows, { top: 0, span: 2 }, 0.15);
    expect(steps.map(s => Math.round(s.p))).toEqual([724, 748, 774, 825]);
    expect(windSteps(rows, { top: 1.2, span: 0.4 }, 0.15).map(s => Math.round(s.p))).toEqual([825]);
  });
});
