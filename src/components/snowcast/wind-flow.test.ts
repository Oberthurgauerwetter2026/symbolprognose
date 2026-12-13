import { describe, expect, it } from "vitest";
import { sampleFlow, type FlowField } from "./wind-flow";
import { windRgb } from "@/lib/snowcast-view";

const field = (temperature: number[]): FlowField => ({
  nx: 2, ny: 2, temperature: new Float32Array(temperature),
  along: new Float32Array([-20, -20, 20, 20]),
  groundY: new Float32Array([100, 100]), slope: new Float32Array([0, 0]), mPerPx: 30,
});

describe("SnowCast lokale Windtemperatur", () => {
  it("zeigt warme Höhenluft und kalte Bodenluft unabhängig von gegenläufigem Wind", () => {
    const f = field([8, 8, -8, -8]);
    const upper = sampleFlow(f, 50, 0, 100, 100), lower = sampleFlow(f, 50, 100, 100, 100);
    expect(upper).toMatchObject({ temperature: 8, along: -20 });
    expect(lower).toMatchObject({ temperature: -8, along: 20 });
    expect(windRgb(upper.temperature)).toEqual([240, 200, 120]);
    expect(windRgb(lower.temperature)).toEqual([120, 188, 246]);
  });
  it("interpoliert die Temperatur weich nach Ort und Höhe vor der Farbzuordnung", () => {
    const f = field([-8, 0, 0, 8]);
    expect(sampleFlow(f, 50, 50, 100, 100).temperature).toBe(0);
    expect(windRgb(sampleFlow(f, 50, 50, 100, 100).temperature)).toEqual([150, 222, 220]);
    expect(sampleFlow(f, 25, 0, 100, 100).temperature).toBe(-6);
  });
  it("erfindet bei fehlender Temperatur keinen warmen Farbton", () => {
    const f = field([NaN, NaN, 8, 8]);
    expect(sampleFlow(f, 50, 0, 100, 100).temperature).toBeNaN();
    expect(sampleFlow(f, 50, 50, 100, 100).temperature).toBeNaN();
    expect(sampleFlow(f, 50, 100, 100, 100).temperature).toBe(8);
  });
  it("hält auch extreme Höhenkälte auf dem nachtblauen Grund deutlich sichtbar", () => {
    const lum = ([r, g, b]: [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const ground = lum([18, 45, 77]);
    for (const temperature of [-40, -25, -18, -10, -3, 0, 5, 12, 25]) expect(lum(windRgb(temperature))).toBeGreaterThan(ground + 80);
    const cold = windRgb(-20), warm = windRgb(15);
    expect(cold[2]).toBeGreaterThan(cold[0]);
    expect(warm[0]).toBeGreaterThan(warm[2]);
  });
});
