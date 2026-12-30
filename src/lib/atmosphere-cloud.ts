/** Pure rules for drawing model cloud as a lit, translucent body. Shape comes only from model cloud cover: no noise, no added structure. */
import { cloudThickness } from './atmosphere';
import { contourSegments, fieldAt } from './atmosphere-contours';

/** High cloud is ice and lets the sky through: full weight up to 5500 m, 65 % from 7000 m. */
export const thinAtHeight = (z: number) => 1 - 0.35 * Math.min(1, Math.max(0, (z - 5500) / 1500));
/** Height in m of a pressure level in the standard atmosphere, only to place the thinning of high cloud. */
export const standardHeight = (p: number) => 44330 * (1 - (p / 1013.25) ** 0.1903);

/** Opacity 0–1: clear below 10 % cover (gaps stay gaps), nearly closed from 90 %. */
export function cloudOpacity(cover: number | null, thin = 1): number {
  const t = cloudThickness(cover);
  return (0.35 * t + 0.65 * t * t * (3 - 2 * t)) * 0.96 * thin;
}

type Rgb = readonly [number, number, number];
const LIT: Rgb = [255, 255, 255], MID: Rgb = [228, 237, 250], DEEP: Rgb = [164, 187, 222], SHADOW: Rgb = [6, 14, 32];

/**
 * RGBA image of a cloud cover field (rows from the top, NaN = no model value). Light falls from the upper left:
 * each pixel knows how much cloud lies above it, so tops are bright, undersides blue-grey, and the air below gets a faint shadow.
 * `thin` is per row (see `thinAtHeight`), `reach` the depth in pixels over which light fades inside cloud.
 */
export function shadeClouds(cover: Float32Array, thin: ArrayLike<number>, width: number, height: number, reach: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(width * height * 4), decay = Math.exp(-1 / Math.max(1, reach));
  let above = new Float32Array(width), aboveDensity = new Float32Array(width), row = new Float32Array(width), density = new Float32Array(width);
  const flank = Math.max(1, Math.round(reach / 3));
  for (let y = 0; y < height; y++) {
    const thinRow = thin[y] ?? 1;
    for (let x = 0; x < width; x++) { const c = cover[y * width + x]!; density[x] = Number.isNaN(c) ? 0 : cloudThickness(c) * thinRow; }
    for (let x = 0; x < width; x++) {
      const c = cover[y * width + x]!, missing = Number.isNaN(c);
      const d = density[x]!, left = x > 0 ? x - 1 : 0;
      // The chart top cuts the sky: cloud there is taken to continue upwards instead of ending in a bright top.
      const shade = y === 0 ? d : decay * (above[x]! + above[left]!) / 2 + (1 - decay) * (aboveDensity[x]! + aboveDensity[left]!) / 2;
      row[x] = shade;
      if (missing) continue;
      const alpha = cloudOpacity(c, thinRow), cast = 0.24 * shade * (1 - alpha), total = alpha + cast;
      if (total < 0.004) continue;
      // Squared: the upper part of a deck stays white, only deep down it turns blue-grey.
      // A side facing the light (cover rising towards the right) is bright, the far side darker: this rounds the bodies.
      const facing = density[Math.min(width - 1, x + flank)]! - density[Math.max(0, x - flank)]!;
      const s = Math.min(1, Math.max(0, shade * shade * 1.15 - 0.55 * facing)) * thinRow * thinRow;
      const from = s < 0.5 ? LIT : MID, to = s < 0.5 ? MID : DEEP, f = s < 0.5 ? s * 2 : (s - 0.5) * 2;
      const o = (y * width + x) * 4;
      for (let k = 0; k < 3; k++) out[o + k] = ((from[k]! + (to[k]! - from[k]!) * f) * alpha + SHADOW[k]! * cast) / total;
      out[o + 3] = total * 255;
    }
    [above, row] = [row, above];
    [aboveDensity, density] = [density, aboveDensity];
  }
  return out;
}

export type EdgeLine = [x1: number, y1: number, x2: number, y2: number];
/**
 * Cloud tops and bases at `level` % cover (50 % = 4/8, more cloud than sky), in pixels.
 * `grid[column][row]` has rows rising in height; steep sides of a cloud get no line and fade softly.
 */
export function cloudEdges(grid: (number | null)[][], xs: number[], ys: number[], level = 50): { top: EdgeLine[]; base: EdgeLine[] } {
  const at = (pos: number[], f: number) => { const i = Math.max(0, Math.min(pos.length - 2, Math.floor(f))); return pos[i]! + (pos[i + 1]! - pos[i]!) * (f - i); };
  const top: EdgeLine[] = [], base: EdgeLine[] = [];
  if (xs.length < 2 || ys.length < 2) return { top, base };
  for (const [c1, r1, c2, r2] of contourSegments(grid, level)) {
    const line: EdgeLine = [at(xs, c1), at(ys, r1), at(xs, c2), at(ys, r2)];
    if (Math.abs(line[2] - line[0]) < 0.35 * Math.abs(line[3] - line[1])) continue;
    const col = (c1 + c2) / 2, mid = (r1 + r2) / 2, rows = (grid[0]?.length ?? 1) - 1;
    const over = fieldAt(grid, col, Math.min(rows, mid + 0.4)), under = fieldAt(grid, col, Math.max(0, mid - 0.4));
    if (over === null || under === null || over === under) continue;
    (over < under ? top : base).push(line);
  }
  return { top, base };
}
