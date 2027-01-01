import { describe, expect, it } from "vitest";
import {
  isSatelliteFramePath,
  satelliteImageVariant,
  satelliteLoadOrder,
  usableSatelliteFrames,
  type CachedSatelliteRegion,
} from "./satellite-cache";

const time = (minute: number) => new Date(Date.UTC(2027, 0, 1, 9, minute)).toISOString();
const expected = [0, 10, 20, 30, 40, 50].map(time);
const cached = (minutes: number[]): CachedSatelliteRegion => ({
  bounds: { wide: [-2, 43, 19, 50], compact: [3, 43, 13, 50] },
  frames: minutes.map((m) => ({ time: time(m), images: { wide: "w", compact: "c" } })),
});

describe("Satelliten-Zwischenspeicher", () => {
  it("nutzt gespeicherte Bilder, auch wenn das neuste noch fehlt", () => {
    expect(usableSatelliteFrames(cached([0, 10, 20, 30, 40]), expected)?.length).toBe(5);
  });

  it("lädt live, wenn der Speicher veraltet oder zu lückenhaft ist", () => {
    expect(usableSatelliteFrames(cached([0, 10]), expected)).toBeNull();
    expect(usableSatelliteFrames(cached([50]), expected)).toBeNull();
  });

  it("zeigt zuerst das sichtbare Bild und holt danach alle übrigen", () => {
    expect(satelliteLoadOrder(5, 4)).toEqual([4, 0, 3, 1, 2]);
  });

  it("nimmt die leichte Fassung nur, wenn sie den Bildschirm füllt", () => {
    expect(satelliteImageVariant([5, 44, 11, 49], [3, 43, 13, 50])).toBe("compact");
    expect(satelliteImageVariant([0, 44, 17, 49], [3, 43, 13, 50])).toBe("wide");
  });

  it("liefert nur Satellitenbilder aus", () => {
    expect(isSatelliteFramePath("satellite/alpen-ch/wide/20270101T0920Z.webp")).toBe(true);
    expect(isSatelliteFramePath("satellite/manifest.json")).toBe(false);
    expect(isSatelliteFramePath("satellite/alpen-ch/wide/../../radar/x.webp")).toBe(false);
  });
});
