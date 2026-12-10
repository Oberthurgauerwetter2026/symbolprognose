import { describe, expect, it } from "vitest";
import { CORE_LEVEL, MAX_GROW, roundFieldContours } from "./field-contours";

const W = 60;
const H = 40;

/** Treppenförmiges Feld mit Kern, Zacken und zwei Phasen. */
function sample() {
  const band = new Uint8Array(W * H);
  const phase = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const stair = Math.floor(y / 4) * 4;
      if (x > 8 + stair / 2 && x < 44 - stair / 3 && y > 5 && y < 34) band[i] = 1;
      if (x > 16 && x < 34 && y > 12 && y < 26) band[i] = 3;
      if (x > 22 && x < 28 && y > 16 && y < 22) band[i] = 6;
      if ((x === 46 || x === 47) && y > 18 && y < 22) band[i] = 2;
      if (band[i]) phase[i] = x < 25 ? 2 : 0;
    }
  }
  return { band, phase };
}

const count = (a: Uint8Array, test: (v: number) => boolean) => a.reduce((s, v) => s + (test(v) ? 1 : 0), 0);

describe("roundFieldContours", () => {
  it("lässt starke Kerne exakt unverändert", () => {
    const { band, phase } = sample();
    const out = roundFieldContours(band, phase, W, H);
    for (let i = 0; i < band.length; i++) {
      expect(out.band[i]! >= CORE_LEVEL).toBe(band[i]! >= CORE_LEVEL);
      if (band[i]! >= CORE_LEVEL) expect(out.band[i]).toBe(band[i]);
    }
  });

  it("erhält die Fläche jeder schwachen Stufe", () => {
    const { band, phase } = sample();
    const out = roundFieldContours(band, phase, W, H);
    // Die Stufen werden einzeln gerundet; am Rand dürfen sich einzelne Punkte überlagern.
    for (let level = 1; level < CORE_LEVEL; level++) {
      const before = count(band, (v) => v >= level);
      expect(Math.abs(count(out.band, (v) => v >= level) - before)).toBeLessThanOrEqual(before * 0.02);
    }
  });

  it("rundet Zacken tatsächlich und setzt neue Punkte nur direkt am Rand", () => {
    const { band, phase } = sample();
    const out = roundFieldContours(band, phase, W, H);
    let changed = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (out.band[i] !== band[i]) changed++;
        if (out.band[i] === 0 || band[i] !== 0) continue;
        let near = Infinity;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const yy = y + dy, xx = x + dx;
            if (yy < 0 || yy >= H || xx < 0 || xx >= W || band[yy * W + xx] === 0) continue;
            near = Math.min(near, Math.hypot(dx, dy));
          }
        }
        expect(near).toBeLessThanOrEqual(MAX_GROW);
      }
    }
    expect(changed).toBeGreaterThan(0);
  });

  it("behält die Phase erhaltener Punkte und erfindet keine neue", () => {
    const { band, phase } = sample();
    const out = roundFieldContours(band, phase, W, H);
    for (let i = 0; i < band.length; i++) {
      if (band[i] && out.band[i]) expect(out.phase[i]).toBe(phase[i]);
      if (out.band[i]) expect([0, 2]).toContain(out.phase[i]);
    }
  });

  it("verändert weder ein trockenes noch ein vollständig nasses Bild und nie die Eingabe", () => {
    const dry = new Uint8Array(W * H);
    expect(roundFieldContours(dry, dry, W, H).band).toBe(dry);
    const full = new Uint8Array(W * H).fill(2);
    expect(Array.from(roundFieldContours(full, dry, W, H).band)).toEqual(Array.from(full));
    const { band, phase } = sample();
    const copy = Uint8Array.from(band);
    roundFieldContours(band, phase, W, H);
    expect(Array.from(band)).toEqual(Array.from(copy));
  });
});
