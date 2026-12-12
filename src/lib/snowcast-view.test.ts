import { describe, it, expect } from "vitest";
import type { Level } from "./snowcast";
import type { Column, SectionHour } from "./snowcast-data";
import { blendHour, groundPhase, hourPreview, lerpAngle, probeAt, sectionSummary, smoothPath, tempRgb } from "./snowcast-view";

const lv = (z: number, t: number, wd = 0): Level => ({ z, t, rh: 100, ws: 20, wd });
const col = (km: number, ground: number, t0: number, precip: number, wd = 0): Column => ({
  sample: { lat: 47.5, lon: 9 + km / 100, km }, ground, t2: t0, rh2: 100, precip, snow: 0,
  // 6.5 K pro km, gesättigt: Feuchtkugel = Temperatur
  levels: [0, 500, 1000, 2000, 3000].map((d) => lv(ground + d, t0 - d * 0.0065, wd)),
});
const hour = (cols: Column[]): SectionHour => ({ time: "2026-12-12T12:00", columns: cols });

describe("snowcast-view", () => {
  it("überblendet Windrichtungen über den kürzeren Bogen", () => {
    expect(lerpAngle(350, 10, 0.5)).toBeCloseTo(0, 5);
    expect(lerpAngle(90, 180, 0.5)).toBeCloseTo(135, 5);
  });
  it("blendHour liegt zwischen beiden Stunden und lässt die Enden unverändert", () => {
    const a = hour([col(0, 400, 6, 0), col(10, 400, 6, 0)]), b = hour([col(0, 400, 2, 2), col(10, 400, 2, 2)]);
    expect(blendHour(a, b, 0)).toBe(a);
    expect(blendHour(a, b, 1)).toBe(b);
    const m = blendHour(a, b, 0.5);
    expect(m.columns[0]!.t2).toBeCloseTo(4, 5);
    expect(m.columns[0]!.precip).toBeCloseTo(1, 5);
    expect(m.columns[0]!.levels[2]!.t).toBeCloseTo(4 - 6.5, 5);
  });
  it("blendHour springt statt zu mischen, wenn die Säulen nicht zusammenpassen", () => {
    const a = hour([col(0, 400, 6, 0)]), b = hour([col(0, 400, 2, 0), col(10, 400, 2, 0)]);
    expect(blendHour(a, b, 0.4)).toBe(a);
    expect(blendHour(a, b, 0.6)).toBe(b);
  });
  it("smoothPath läuft durch alle Stützpunkte", () => {
    const d = smoothPath([[0, 0], [10, 5], [20, 0]]);
    expect(d.startsWith("M0.0,0.0")).toBe(true);
    expect(d).toContain(" 10.0,5.0");
    expect(d.endsWith("20.0,0.0")).toBe(true);
    expect(smoothPath([])).toBe("");
  });
  it("Temperaturfarben: kalt blau, warm rötlich", () => {
    const c = tempRgb(-15), w = tempRgb(15);
    expect(c[2]).toBeGreaterThan(c[0]);
    expect(w[0]).toBeGreaterThan(w[2]);
    expect(tempRgb(-80)).toEqual(tempRgb(-25));
  });
  it("Niederschlagsart am Boden folgt der Schneefallgrenze", () => {
    expect(groundPhase({ freezing: 400, wetBulbZero: 400, snowLine: 400, snowLow: 400, snowHigh: 400, inversion: false }, 400)).toBe("snow");
    expect(groundPhase({ freezing: 900, wetBulbZero: 700, snowLine: 550, snowLow: 410, snowHigh: 700, inversion: false }, 400)).toBe("sleet");
    expect(groundPhase({ freezing: 1500, wetBulbZero: 1300, snowLine: 1200, snowLow: 1100, snowHigh: 1300, inversion: false }, 400)).toBe("rain");
  });
  it("Zusammenfassung: trocken, Regen, Schnee bis zum Boden, gemischt", () => {
    const dry = sectionSummary(hourPreview(hour([col(0, 400, 6, 0), col(10, 400, 6, 0)])));
    expect(dry.icon).toBe("dry");
    expect(dry.detail).toContain("Schneefallgrenze");
    const rain = sectionSummary(hourPreview(hour([col(0, 400, 6, 1), col(10, 400, 6, 1)])));
    expect(rain.icon).toBe("rain");
    // 6 °C am Boden, 6.5 K/km: +1 °C liegt rund 770 m über dem Boden
    expect(rain.detail).toContain("1'150 m");
    const snow = sectionSummary(hourPreview(hour([col(0, 400, -2, 1), col(10, 400, -2, 1)])));
    expect(snow.icon).toBe("snow");
    expect(snow.title).toBe("Schneefall bis in tiefe Lagen");
    const mixed = sectionSummary(hourPreview(hour([col(0, 400, 6, 1), col(10, 1500, -2, 1)])));
    expect(mixed.icon).toBe("mixed");
  });
  it("hourPreview zählt nur nasse Stützpunkte als Niederschlagsart", () => {
    const p = hourPreview(hour([col(0, 400, -2, 0), col(10, 400, 6, 0.05)]));
    expect(p.phases).toEqual([]);
    expect(p.allToGround).toBe(false);
    expect(p.precipMax).toBeCloseTo(0.05, 5);
  });
  it("probeAt mischt zwischen zwei Säulen und fällt unter dem Boden auf die Geländehöhe", () => {
    const h = hour([col(0, 400, 6, 0), col(10, 600, 2, 0)]);
    const an = h.columns.map(() => ({ freezing: 1000, wetBulbZero: 900, snowLine: 800, snowLow: 700, snowHigh: 900, inversion: false }));
    const p = probeAt(h, an, 5, 100)!;
    expect(p.ground).toBeCloseTo(500, 5);
    expect(p.z).toBeCloseTo(500, 5);
    expect(p.lon).toBeCloseTo(9.05, 5);
    const g = probeAt(h, an, 0, null)!;
    expect(g.t).toBeCloseTo(6, 5);
    expect(g.snowLine).toBe(800);
  });
});
