import { describe, expect, it } from 'vitest';
import { cloudEdges, cloudOpacity, shadeClouds, standardHeight, thinAtHeight } from './atmosphere-cloud';

const image = (covers: number[], thin = 1) => {
  const w = 3, h = covers.length, data = new Float32Array(w * h);
  covers.forEach((c, y) => data.fill(c, y * w, (y + 1) * w));
  const out = shadeClouds(data, new Array<number>(h).fill(thin), w, h, 3);
  return (y: number) => [...out.slice((y * w + 1) * 4, (y * w + 1) * 4 + 4)];
};

describe('Wolkendarstellung aus Modellwerten', () => {
  it('lässt Lücken frei und wird mit mehr Bedeckung dichter', () => {
    expect(cloudOpacity(0)).toBe(0);
    expect(cloudOpacity(10)).toBe(0);
    expect(cloudOpacity(null)).toBe(0);
    expect(cloudOpacity(30)).toBeGreaterThan(0);
    expect(cloudOpacity(60)).toBeGreaterThan(cloudOpacity(30));
    expect(cloudOpacity(100)).toBeGreaterThan(0.9);
    expect(image([0, 0, 0])(1)[3]).toBe(0);
    expect(image([Number.NaN, Number.NaN])(1)[3]).toBe(0);
  });
  it('zeichnet hohe Wolken dünner', () => {
    expect(thinAtHeight(2000)).toBe(1);
    expect(thinAtHeight(8000)).toBeCloseTo(0.65);
    expect(cloudOpacity(100, thinAtHeight(9000))).toBeLessThan(cloudOpacity(100) * 0.7);
    expect(standardHeight(500)).toBeGreaterThan(5400);
    expect(standardHeight(500)).toBeLessThan(5700);
  });
  it('zeigt die Obergrenze einer Decke hell und die Unterseite schattiert', () => {
    const deck = image([0, 0, 100, 100, 100, 100, 100, 100, 100, 100]);
    expect(deck(2)[0]!).toBeGreaterThan(deck(9)[0]! + 60);
    expect(deck(9)[2]!).toBeGreaterThan(deck(9)[0]!);
  });
  it('hellt die dem Licht zugewandte Seite auf und schattiert die abgewandte', () => {
    // A column of cloud in the middle of a clear sky.
    const w = 15, h = 20, data = new Float32Array(w * h);
    for (let y = 0; y < h; y++) data.fill(100, y * w + 4, y * w + 11);
    const out = shadeClouds(data, new Array<number>(h).fill(1), w, h, 9);
    const red = (x: number) => out[(15 * w + x) * 4]!;
    expect(red(4)).toBeGreaterThan(red(10) + 30);
  });
  it('unterscheidet Wolkenobergrenze und Wolkenuntergrenze', () => {
    const column = [0, 0, 100, 100, 0, 0];
    const { top, base } = cloudEdges([column, column], [0, 100], [50, 40, 30, 20, 10, 0]);
    // Direction of a line is irrelevant, only its height and span.
    const span = (lines: number[][]) => lines.map(([a, b, c, d]) => [Math.min(a!, c!), b, Math.max(a!, c!), d]);
    expect(span(base)).toEqual([[0, 35, 100, 35]]);
    expect(span(top)).toEqual([[0, 15, 100, 15]]);
  });
});
