import { describe, expect, it } from "vitest";
import {
  PHASE_DRY, PHASE_FZRA, PHASE_RAIN, PHASE_SLEET, PHASE_SNOW,
  createMask, createMaskStore, maskAt, maskCode, particleShows,
} from "./precip-particles";

describe("bewegte Flocken und Tropfen", () => {
  it("zeigt über trockenem Gebiet nie ein Teilchen", () => {
    expect(particleShows("flake", maskCode(PHASE_DRY, 5), 0, 1)).toBe(false);
    expect(particleShows("drop", maskCode(PHASE_DRY, 5), 0, 0)).toBe(false);
  });

  it("zeigt Flocken nur über Schnee und Tropfen nur über Regen und Glatteisregen", () => {
    expect(particleShows("flake", maskCode(PHASE_SNOW, 5), 0, 0)).toBe(true);
    expect(particleShows("drop", maskCode(PHASE_SNOW, 5), 0, 0)).toBe(false);
    expect(particleShows("drop", maskCode(PHASE_RAIN, 5), 0, 0)).toBe(true);
    expect(particleShows("flake", maskCode(PHASE_RAIN, 5), 0, 0)).toBe(false);
    expect(particleShows("drop", maskCode(PHASE_FZRA, 5), 0, 0)).toBe(true);
    expect(particleShows("flake", maskCode(PHASE_FZRA, 5), 0, 0)).toBe(false);
  });

  it("mischt im Schneeregen Flocken und Tropfen je zur Hälfte", () => {
    const code = maskCode(PHASE_SLEET, 5);
    expect(particleShows("flake", code, 0, 1)).toBe(true);
    expect(particleShows("flake", code, 0, 2)).toBe(false);
    expect(particleShows("drop", code, 0, 2)).toBe(true);
    expect(particleShows("drop", code, 0, 1)).toBe(false);
  });

  it("dünnt schwachen Niederschlag aus, kräftigen nicht", () => {
    expect(particleShows("drop", maskCode(PHASE_RAIN, 0.3), 0.7, 0)).toBe(false);
    expect(particleShows("drop", maskCode(PHASE_RAIN, 2), 0.7, 0)).toBe(true);
    expect(particleShows("drop", maskCode(PHASE_RAIN, 8), 0.95, 0)).toBe(true);
  });

  it("liest das Abbild an der Bildschirmstelle und ausserhalb trocken", () => {
    const mask = createMask(80, 40, 8);
    mask.data[2 * mask.w + 3] = maskCode(PHASE_SNOW, 1);
    expect(maskAt(mask, 3 * 8 + 4, 2 * 8 + 4) & 7).toBe(PHASE_SNOW);
    expect(maskAt(mask, 0, 0)).toBe(0);
    expect(maskAt(mask, -1, 5)).toBe(0);
    expect(maskAt(mask, 80, 5)).toBe(0);
  });

  it("lässt nur die meldende Ebene ihr Abbild wieder löschen", () => {
    const store = createMaskStore();
    const a = {}, b = {};
    const mask = createMask(8, 8, 8);
    store.publish(a, mask);
    store.clear(b);
    expect(store.mask).toBe(mask);
    store.clear(a);
    expect(store.mask).toBeNull();
  });
});
