import { describe, it, expect } from "vitest";
import { analyseColumn, columnStepKm, haversineKm, sampleRoute, sampleStops, wetBulb, PRESET_ROUTES, type Level } from "./snowcast";

const lv = (z: number, t: number, rh = 95): Level => ({ z, t, rh, ws: 0, wd: 0 });

describe("snowcast", () => {
  it("Feuchtkugel ist bei Sättigung gleich der Temperatur, bei trockener Luft tiefer", () => {
    expect(wetBulb(5, 100)).toBeCloseTo(5, 0);
    expect(wetBulb(5, 50)).toBeLessThan(2);
  });
  it("Schneefallgrenze liegt unter der Nullgradgrenze", () => {
    const col = [lv(400, 4), lv(1000, 1), lv(1500, -2), lv(3000, -12)];
    const a = analyseColumn(col, 400);
    expect(a.freezing!).toBeGreaterThan(1100);
    expect(a.snowLine!).toBeLessThan(a.freezing!);
  });
  it("trockene Luft drückt die Schneefallgrenze weiter nach unten", () => {
    const wet = analyseColumn([lv(400, 4, 98), lv(1500, -2, 98), lv(3000, -12, 98)], 400);
    const dry = analyseColumn([lv(400, 4, 60), lv(1500, -2, 60), lv(3000, -12, 60)], 400);
    expect(dry.snowLine!).toBeLessThan(wet.snowLine!);
  });
  it("ganz kalte Säule: Schnee bis zum Boden", () => {
    expect(analyseColumn([lv(400, -3), lv(1500, -8)], 400).snowLine).toBe(400);
  });
  it("Warmschicht über Kaltluft wird als Inversion erkannt", () => {
    const a = analyseColumn([lv(400, -1), lv(900, 2), lv(1500, -3)], 400);
    expect(a.inversion).toBe(true);
    expect(a.freezing!).toBeGreaterThan(900);
  });
  it("Strecke Frauenfeld–Romanshorn ist rund 40 km lang", () => {
    const s = sampleRoute(PRESET_ROUTES[0]!.points);
    expect(s.at(-1)!.km).toBeGreaterThan(38);
    expect(s.at(-1)!.km).toBeLessThan(45);
  });
  it("folgt im Thurtal dem Tal über Müllheim und steigt nach Weinfelden über den Ottenberg", () => {
    const points = PRESET_ROUTES[0]!.points;
    expect(points.map((p) => p.name)).toEqual(["Frauenfeld", "Felben", "Müllheim", "Märstetten", "Weinfelden", "Ottenberg", "Erlen", "Amriswil", "Romanshorn"]);
    // Der Gipfel ist Wegpunkt, kein Ort; die Mittellandstrecke bleibt im Tal
    expect(points.filter((p) => p.via).map((p) => p.name)).toEqual(["Ottenberg"]);
    expect(PRESET_ROUTES.find((r) => r.id === "schweiz")!.points.map((p) => p.name)).not.toContain("Ottenberg");
    const west = sampleRoute(points, 0.4, 100).filter((p) => p.lon > 8.96 && p.lon < 9.05);
    expect(west.length).toBeGreaterThan(0);
    expect(Math.min(...west.map((p) => p.lat))).toBeGreaterThan(47.58);
  });
  it("bietet fünf freigegebene See-, Mittelland-, Alpen- und Regionalstrecken", () => {
    expect(PRESET_ROUTES).toHaveLength(5);
    const names = (id: string) => PRESET_ROUTES.find((r) => r.id === id)!.points.map((p) => p.name);
    expect(names("see")).toEqual(["Stein am Rhein", "Steckborn", "Kreuzlingen", "Romanshorn", "Arbon", "Rorschach"]);
    expect(names("schweiz").slice(0, 4)).toEqual(["Genf", "Bern", "Zürich", "Winterthur"]);
    expect(names("tessin")).toEqual(["Lugano", "Bellinzona", "San Bernardino", "Chur", "Sargans", "Altstätten", "Rorschach", "Arbon", "Romanshorn"]);
    expect(names("alpstein")).toEqual(["Säntis", "Herisau", "St. Gallen", "Romanshorn"]);
  });
  it("Modellsäulen stehen genau auf den Orten und sind sparsam gesetzt", () => {
    for (const r of PRESET_ROUTES) {
      const s = sampleStops(r.points, columnStepKm(r.points));
      for (const p of r.points) expect(Math.min(...s.map((q) => haversineKm(p, q)))).toBeLessThan(0.05);
      for (let i = 1; i < s.length; i++) expect(s[i]!.km).toBeGreaterThan(s[i - 1]!.km);
      expect(s.length).toBeLessThanOrEqual(40);
    }
    const fwr = PRESET_ROUTES[0]!.points;
    expect(sampleStops(fwr, columnStepKm(fwr)).length).toBeGreaterThanOrEqual(fwr.length);
    expect(sampleStops(fwr, columnStepKm(fwr)).length).toBeLessThan(sampleRoute(fwr, 3).length);
  });
});
