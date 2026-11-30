import { describe, expect, it } from 'vitest';
import { DISPLAY_SCALE, SCALE, SNOW_SCALE } from './radar-palette';
import { ACCUM_CLASSES } from './accum-classes';
import { cropGrid, pastRainSurface } from './sums-preview';
import { mercatorLat, mercatorLon, previewPoint, renderRadarStill, renderSumsStill, sampleGrid, type PreviewView } from './tile-preview';

const view: PreviewView = { w: 100, h: 100, x0: 0.524, y0: 0.348, x1: 0.528, y1: 0.351 };
const box = { minLat: mercatorLat(view.y1), maxLat: mercatorLat(view.y0), minLon: mercatorLon(view.x0), maxLon: mercatorLon(view.x1) };
const uniform = (rgb: number[], alpha: number) => {
  const data = new Uint8ClampedArray(4 * 4 * 4);
  for (let i = 0; i < 16; i++) data.set([rgb[0]!, rgb[1]!, rgb[2]!, alpha], i * 4);
  return { w: 4, h: 4, data };
};
const centre = (out: Uint8ClampedArray) => Array.from(out.slice((5 * 10 + 5) * 4, (5 * 10 + 5) * 4 + 4));

describe('Kachel-Standbilder', () => {
  it('legt Orte an ihre Stelle im Kartenausschnitt', () => {
    const p = previewPoint(view, mercatorLat(0.3495), mercatorLon(0.526));
    expect(p.x).toBeCloseTo(0.5, 6);
    expect(p.y).toBeCloseTo(0.5, 6);
  });
  it('färbt Regen mit der Anzeige-Palette der Radarkarte', () => {
    expect(centre(renderRadarStill(uniform(SCALE[3]!.rgb, 255), box, view, 10, 10))).toEqual([...DISPLAY_SCALE[3]!.rgb, 255]);
  });
  it('zeigt Schnee in der Schneefarbe statt als Regen', () => {
    expect(centre(renderRadarStill(uniform(SCALE[0]!.rgb, 215), box, view, 10, 10)).slice(0, 3)).toEqual(SNOW_SCALE[0]!.rgb);
  });
  it('lässt trockene Flächen leer', () => {
    expect(centre(renderRadarStill(uniform([0, 0, 0], 0), box, view, 10, 10))).toEqual([0, 0, 0, 0]);
  });
  it('liefert ausserhalb des Windgitters keinen Wert', () => {
    expect(sampleGrid([1, 2, 3, 4], [47, 48], [9, 10], 47.5, 9.5)).toBeCloseTo(2.5);
    expect(sampleGrid([1, 2, 3, 4], [47, 48], [9, 10], 49, 9.5)).toBeNull();
  });
  it('färbt Summen in den Mengenklassen der Summenkarte und lässt Trockenes leer', () => {
    const lat = [box.minLat, box.maxLat], lon = [box.minLon, box.maxLon];
    expect(centre(renderSumsStill([5, 5, 5, 5], lat, lon, view, 10, 10))).toEqual([...ACCUM_CLASSES[2]!.rgb, 255]);
    expect(centre(renderSumsStill([0, 0, 0, 0], lat, lon, view, 10, 10))).toEqual([0, 0, 0, 0]);
    expect(centre(renderSumsStill([-1, 5, 5, 5], lat, lon, view, 10, 10))).toEqual([0, 0, 0, 0]);
  });
  it('nimmt die Radarfläche, bei mehr als 25 % fehlenden Stunden die Modellfläche', () => {
    const radar = { gridLat: [47, 48], gridLon: [9, 10], rain: { 12: [4, 4, 4, 4] }, missingHours: { 12: 3 }, t: '', source: '' };
    const base = { gridLat: [46, 49], gridLon: [8, 11], rain: { 12: [1, 1, 1, 1] }, stations: [] };
    expect(pastRainSurface({ ...base, radar }, 12).values).toEqual([4, 4, 4, 4]);
    expect(pastRainSurface({ ...base, radar: { ...radar, missingHours: { 12: 4 } } }, 12).values).toEqual([1, 1, 1, 1]);
    expect(pastRainSurface({ ...base, radar: null }, 12).gridLat).toEqual([46, 49]);
  });
  it('schneidet die Fläche samt Rand auf den Kachelausschnitt zu', () => {
    const gridLat = [40, 41, 42, 43, 44, 45], gridLon = [0, 1, 2, 3, 4, 5];
    const values = gridLat.flatMap(a => gridLon.map(o => a * 10 + o));
    const cut = cropGrid({ gridLat, gridLon, values }, { minLat: 42, maxLat: 43, minLon: 2, maxLon: 3 }, 1);
    expect(cut.gridLat).toEqual([41, 42, 43, 44]);
    expect(cut.gridLon).toEqual([1, 2, 3, 4]);
    expect(cut.values[0]).toBe(411);
    expect(cut.values).toHaveLength(16);
  });
});
