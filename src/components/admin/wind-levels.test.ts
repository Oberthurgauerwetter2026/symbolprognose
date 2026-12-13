import { describe, expect, it } from 'vitest';
import { windBetween, type WindRow } from './wind-levels';

const row = (ws: number | null, wd: number | null): WindRow => ({ key: String(ws), title: '', height: '', ws, wd });

describe('windBetween', () => {
  it('gives each level its own wind at the centre of its band', () => {
    const rows = [row(80, 270), row(20, 180)];
    const top = windBetween(rows, 0.5)!, bottom = windBetween(rows, 1.5)!;
    expect(top.e).toBeCloseTo(80); expect(top.n).toBeCloseTo(0); expect(top.speed).toBeCloseTo(80);
    expect(bottom.e).toBeCloseTo(0); expect(bottom.n).toBeCloseTo(20);
  });
  it('blends components between two levels and holds the outermost level beyond them', () => {
    const rows = [row(80, 270), row(20, 180)], mid = windBetween(rows, 1)!;
    expect(mid.e).toBeCloseTo(40); expect(mid.n).toBeCloseTo(10);
    expect(windBetween(rows, 0)!.speed).toBeCloseTo(80);
    expect(windBetween(rows, 2)!.speed).toBeCloseTo(20);
  });
  it('uses the neighbour for a level without wind and reports none when nothing is known', () => {
    expect(windBetween([row(null, null), row(30, 90)], 0.6)!.e).toBeCloseTo(-30);
    expect(windBetween([row(null, null)], 0.5)).toBeNull();
    expect(windBetween([], 0.5)).toBeNull();
  });
});
