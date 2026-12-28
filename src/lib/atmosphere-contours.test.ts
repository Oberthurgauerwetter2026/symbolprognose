import { describe, it, expect } from 'vitest';
import { atHeight, contourSegments, lowInversions, bandValue, bandTone, fieldAt, blendClose, inversionMask, refineColumns, refinePositions, lowFogLayers, fogSummary } from './atmosphere-contours';

describe('Isolinien und untere Schichten', () => {
  it('eine Isolinie schneidet die Zelle dort, wo der Wert linear erreicht wird', () => {
    // Spalte 0: 0 °C unten, 10 °C oben; Spalte 1 gleich → waagrechte Linie auf halber Höhe
    expect(contourSegments([[0, 10], [0, 10]], 5)).toEqual([[1, 0.5, 0, 0.5]]);
    expect(contourSegments([[0, 10], [0, 10]], 2)[0]![1]).toBeCloseTo(0.2);
  });
  it('ohne Übergang oder mit fehlender Ecke entsteht keine Linie', () => {
    expect(contourSegments([[0, 1], [2, 3]], 5)).toEqual([]);
    expect(contourSegments([[0, null], [10, 10]], 5)).toEqual([]);
  });
  it('ein Sattel ergibt zwei getrennte Linienstücke', () => {
    expect(contourSegments([[10, 0], [0, 10]], 5)).toHaveLength(2);
  });
  it('Werte nach Höhe: linear zwischen den Flächen, ausserhalb nichts', () => {
    const p = [{ z: 400, t: 2, rh: 100 }, { z: 800, t: -2, rh: 60, cc: 80 }, { z: 1200, t: 4, rh: 20, cc: 0 }];
    expect(atHeight(p, 600)).toEqual({ t: 0, rh: 80, cc: 80 });
    expect(atHeight(p, 1000)).toEqual({ t: 1, rh: 40, cc: 40 });
    expect(atHeight(p, 300)).toBeNull();
    expect(atHeight(p, 1300)).toBeNull();
  });
  it('Inversion: zusammenhängende Erwärmung mit der Höhe ist eine Schicht, kleine Schwankungen zählen nicht', () => {
    const p = [{ z: 440, t: 1 }, { z: 550, t: 0 }, { z: 770, t: 2 }, { z: 1000, t: 5 }, { z: 1500, t: 3 }, { z: 2000, t: 3.1 }, { z: 3000, t: -3 }];
    expect(lowInversions(p)).toEqual([{ base: 550, top: 1000, dT: 5 }]);
    expect(lowInversions([{ z: 400, t: 5 }, { z: 900, t: 2 }, { z: 1500, t: -2 }])).toEqual([]);
  });
  it('Farbstufen wechseln genau auf den Konturwerten', () => {
    expect(bandValue(19.9, 10)).toBe(15);
    expect(bandValue(20, 10)).toBe(25);
    expect(bandValue(0, 10)).toBe(5);
  });
  it('feine Farbstufen: ein Ton je Stufe, nur einmal berechnet, 100 % bleibt in der letzten Stufe', () => {
    let calls = 0;
    const tone = bandTone((v: number) => { calls++; return v; }, 5, 99.9);
    expect(tone(12)).toBe(12.5);
    expect(tone(14.9)).toBe(12.5);
    expect(tone(15)).toBe(17.5);
    expect(tone(100)).toBe(97.5);
    expect(tone(-0.1)).toBe(-2.5);
    expect(calls).toBe(4);
  });
  it('Feldwert zwischen vier Gitterpunkten ist bilinear, an Lücken und ausserhalb fehlt er', () => {
    const g = [[0, 10], [20, 30]];
    expect(fieldAt(g, 0.5, 0.5)).toBe(15);
    expect(fieldAt(g, 1, 1)).toBe(30);
    expect(fieldAt(g, 0, 0.25)).toBe(2.5);
    expect(fieldAt(g, 1.2, 0)).toBeNull();
    expect(fieldAt([[0, null], [20, 30]], 0.5, 0.5)).toBeNull();
  });
});

describe('weiche Streckenfelder', () => {
  it('führt Zwischenspalten durch jeden Modellwert, ohne über die Nachbarwerte hinauszugehen', () => {
    const fine = refineColumns([[0], [10], [100], [100]], 4);
    expect(fine).toHaveLength(13);
    expect([fine[0]![0], fine[4]![0], fine[8]![0], fine[12]![0]]).toEqual([0, 10, 100, 100]);
    fine.slice(4, 9).forEach(col => { expect(col[0]!).toBeGreaterThanOrEqual(10); expect(col[0]!).toBeLessThanOrEqual(100); });
    fine.slice(8).forEach(col => expect(col[0]).toBe(100));
    expect(refinePositions([0, 40, 120], 4)).toEqual([0, 10, 20, 30, 40, 60, 80, 100, 120]);
  });
  it('erfindet neben fehlenden Modellwerten nichts', () => {
    const fine = refineColumns([[5], [null], [7]], 2);
    expect(fine.map(c => c[0])).toEqual([5, null, null, null, 7]);
  });
  it('bleibt bei ungleichen Kilometerabständen auf einer linearen Rampe knickfrei', () => {
    const kms = [0, 100, 105, 110, 210];
    const fine = refineColumns(kms.map(k => [k]), 4, kms);
    const fKms = refinePositions(kms, 4);
    fine.forEach((col, i) => expect(col[0]!).toBeCloseTo(fKms[i]!, 5));
  });
  it('markiert nur Schichten, die mit der Höhe um mindestens 0.3 K wärmer werden', () => {
    const mask = inversionMask([[5, 4, 4.5, 6, 3], [5, 4, 4.15, 3, 2], [5, null, 6, 7, 6]]);
    expect(mask[0]).toEqual([0, 1, 1, 1, 0]);
    expect(mask[1]![1]).toBeCloseTo(0.5); expect(mask[1]![2]).toBeCloseTo(0.5); expect(mask[1]![3]).toBe(0);
    expect(mask[2]).toEqual([0, 0, 1, 1, 0]);
  });
  it('mischt nur eng beieinanderstehende Streckenpunkte', () => {
    const [a, b, c] = blendClose([[100], [0], [50]], [0, 2, 60], 10);
    expect(Math.abs(a![0]! - b![0]!)).toBeLessThan(2);
    expect(a![0]!).toBeGreaterThan(40); expect(a![0]!).toBeLessThan(60);
    expect(c![0]!).toBeCloseTo(50, 3);
    expect(blendClose([[1], [null]], [0, 1], 10)[1]![0]).toBeNull();
  });
});


describe('Nebel und Hochnebel: Modellabschätzung', () => {
  const l = (z: number, rh: number, cc: number | null = null) => ({ z, rh, cc, t: 2 });
  it('Bodennebel beginnt am Boden und endet am interpolierten Feuchteabfall', () => {
    const fog = lowFogLayers([l(400, 100), l(800, 100), l(1200, 80), l(2600, 40)]);
    expect(fog).toEqual([{base:400, top:900, ground:true, openTop:false}]);
    expect(fogSummary(fog)).toBe('Bodennebel bis 900 m ü. M.');
  });
  it('abgehobener Hochnebel hat eine eigene Basis und Obergrenze', () => {
    expect(lowFogLayers([l(400,80),l(800,100),l(1200,100),l(1600,80),l(2600,40)]))
      .toEqual([{base:700,top:1300,ground:false,openTop:false}]);
  });
  it('90 % Feuchte braucht Modellwolken, trockene Inversionen sind kein Nebel', () => {
    expect(lowFogLayers([l(400,92,80), l(800,92,80), l(1200,70,0)])?.[0]?.ground).toBe(true);
    expect(lowFogLayers([l(400,92,0), l(800,92,0), l(1200,70,0)])).toEqual([]);
    expect(lowFogLayers([{...l(400,50),t:0},{...l(800,50),t:5},l(2600,20)])).toEqual([]);
  });
  it('mehrere Feuchteschichten bleiben durch trockene Luft getrennt', () => {
    const layers = lowFogLayers([l(400,100),l(800,80),l(1200,100),l(1600,80),l(2600,40)]);
    expect(layers).toHaveLength(2);
    expect(layers![0]!.top).toBeLessThan(layers![1]!.base);
  });
  it('fehlende oder ungeordnete Profile melden unbekannt, nicht trocken', () => {
    expect(lowFogLayers([])).toBeNull();
    expect(lowFogLayers([l(400,100),l(800,NaN)])).toBeNull();
    expect(lowFogLayers([l(800,100),l(400,100)])).toBeNull();
    expect(fogSummary(null)).toBe('Nebelgrenze nicht bestimmbar');
  });
  it('ungeschlossener Deckel und 2500-m-Grenze sind keine ermittelte Obergrenze', () => {
    const fog = lowFogLayers([l(400,100),l(800,100),l(2800,100)]);
    expect(fog).toEqual([{base:400,top:2500,ground:true,openTop:true}]);
    expect(fogSummary(fog)).toContain('mindestens 2500');
    expect(lowFogLayers([l(400,100),l(800,100)])?.[0]?.openTop).toBe(true);
  });
});
