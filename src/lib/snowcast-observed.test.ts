import { describe, expect, it } from "vitest";
import { analyseColumn, type Level } from "./snowcast";
import type { SectionHour } from "./snowcast-data";
import { applyObserved, type ObservedStation } from "./snowcast-observed";

const NOW = new Date("2026-12-13T11:30").getTime();
const iso = (h: number) => `2026-12-13T${String(h).padStart(2, "0")}:00`;
/** Modell: 4 °C auf 400 m, −0.6 °C je 100 m, gesättigt → Schneefallgrenze um 900 m. */
const levels = (): Level[] => [400, 700, 1000, 1500, 2000, 2500, 3000].map((z) => ({ z, t: 4 - (z - 400) * 0.006, rh: 95, ws: 10, wd: 270 }));
const hours = (n = 6): SectionHour[] => Array.from({ length: n }, (_, i) => ({ time: iso(11 + i), columns: [0, 0.2].map((dLon, c) => ({ sample: { lat: 47.57, lon: 9.1 + dLon, km: c * 15 }, ground: 400, t2: 4, rh2: 95, precip: 1, snow: 0, levels: levels() })) }));
const station = (over: Partial<ObservedStation> = {}): ObservedStation => ({ lat: 47.57, lon: 9.1, altitude: 400, humidity: 95, temperature: 1, t: NOW - 10 * 60_000, ...over });
const line = (h: SectionHour, c = 0) => analyseColumn(h.columns[c]!.levels, h.columns[c]!.ground).snowLine!;

describe("applyObserved", () => {
  it("senkt die Schneefallgrenze bei «Jetzt», wenn die Stationen kälter messen als das Modell", () => {
    const raw = hours(), { hours: out, info } = applyObserved(raw, [station(), station({ altitude: 900, temperature: -2 })], NOW);
    expect(info?.count).toBe(2);
    expect(line(out[0]!)).toBeLessThan(line(raw[0]!) - 200);
    expect(out[0]!.columns[0]!.t2).toBeLessThan(2.5);
  });
  it("klingt über drei Stunden ab und lässt spätere Modellstunden unverändert", () => {
    const raw = hours(), { hours: out, info } = applyObserved(raw, [station()], NOW);
    expect(line(out[1]!)).toBeGreaterThan(line(out[0]!));
    expect(line(out[2]!)).toBeGreaterThan(line(out[1]!));
    expect(out[4]).toBe(raw[4]);
    expect(info?.until).toBe(info!.at + 180 * 60_000);
  });
  it("lässt das Modell stehen ohne frische, nahe oder plausible Messung", () => {
    const raw = hours();
    expect(applyObserved(raw, [station({ t: NOW - 60 * 60_000 })], NOW).hours).toBe(raw);
    expect(applyObserved(raw, [station({ lat: 46.0, lon: 8.95 })], NOW).hours).toBe(raw);
    expect(applyObserved(raw, [station({ temperature: -20 })], NOW).hours).toBe(raw);
    expect(applyObserved(raw, [station({ temperature: null })], NOW).info).toBeNull();
    expect(applyObserved(raw, [], NOW).info).toBeNull();
  });
  it("wirkt nahe der Station stärker als 15 km entfernt und nicht in grosser Höhe", () => {
    const raw = hours(), { hours: out } = applyObserved(raw, [station()], NOW);
    const near = raw[0]!.columns[0]!.t2! - out[0]!.columns[0]!.t2!, far = raw[0]!.columns[1]!.t2! - out[0]!.columns[1]!.t2!;
    expect(near).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(0);
    expect(out[0]!.columns[0]!.levels.at(-1)!.t).toBeCloseTo(raw[0]!.columns[0]!.levels.at(-1)!.t, 3);
  });
});
