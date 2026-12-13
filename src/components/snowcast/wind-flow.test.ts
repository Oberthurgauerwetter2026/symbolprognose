import { describe, expect, it } from "vitest";
import { sampleFlow, type FlowField } from "./wind-flow";
import { tempRgb } from "@/lib/snowcast-view";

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
    expect(tempRgb(upper.temperature)).toEqual([176, 140, 98]);
    expect(tempRgb(lower.temperature)).toEqual([44, 84, 142]);
  });
  it("interpoliert die Temperatur weich nach Ort und Höhe vor der Farbzuordnung", () => {
    const f = field([-8, 0, 0, 8]);
    expect(sampleFlow(f, 50, 50, 100, 100).temperature).toBe(0);
    expect(tempRgb(sampleFlow(f, 50, 50, 100, 100).temperature)).toEqual([112, 156, 184]);
    expect(sampleFlow(f, 25, 0, 100, 100).temperature).toBe(-6);
  });
  it("erfindet bei fehlender Temperatur keinen warmen Farbton", () => {
    const f = field([NaN, NaN, 8, 8]);
    expect(sampleFlow(f, 50, 0, 100, 100).temperature).toBeNaN();
    expect(sampleFlow(f, 50, 50, 100, 100).temperature).toBeNaN();
    expect(sampleFlow(f, 50, 100, 100, 100).temperature).toBe(8);
  });
});
