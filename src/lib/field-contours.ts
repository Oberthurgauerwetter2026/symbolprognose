/**
 * Ruhigere Konturen der Niederschlagsfelder – rein räumlich, je Einzelbild.
 *
 * Die Kante jeder schwachen Farbstufe wird über ein Abstandsfeld gerundet;
 * die Fläche der Stufe bleibt gleich gross, neue Randpunkte liegen höchstens
 * 1.5 Bildpunkte neben dem ursprünglichen Niederschlag. Starke Kerne (ab
 * CORE_LEVEL) bleiben exakt erhalten, die Phase erhaltener Punkte ebenso.
 * Kein Zeitbezug: keine Bewegungsvektoren, kein Morphing, keine Überblendung,
 * keine Kleinzellenentfernung, kein Auffüllen, kein Rauschen.
 */

/** Ab dieser Farbstufe (gelb) wird die Geometrie nie verändert. */
export const CORE_LEVEL = 5;
/** Neue Randpunkte liegen höchstens so weit neben der ursprünglichen Stufe. */
export const MAX_GROW = 1.5;

const SIGMA = 1.6;
const RADIUS = 6;
/** Tiefer als so viele Bildpunkte im Feld liegende Punkte bleiben sicher erhalten. */
const DEEP = 4;
const MARGIN = 14;
const INF = 1e20;

const KERNEL = (() => {
  const k = new Float32Array(2 * RADIUS + 1);
  let sum = 0;
  for (let i = -RADIUS; i <= RADIUS; i++) sum += k[i + RADIUS] = Math.exp(-(i * i) / (2 * SIGMA * SIGMA));
  for (let i = 0; i < k.length; i++) k[i] = k[i]! / sum;
  return k;
})();

/**
 * Quadrierter euklidischer Abstand jedes Punkts zum nächsten Punkt mit
 * `mask === feature` (exakt, Felzenszwalb/Meijster). Ohne solchen Punkt: INF.
 */
function distSq(
  mask: Uint8Array, feature: number, w: number, h: number,
  out: Float32Array, v: Int32Array, z: Float32Array, g: Float32Array,
): void {
  // 1. Spalten: senkrechter Abstand.
  for (let x = 0; x < w; x++) {
    let d = INF;
    for (let y = 0; y < h; y++) {
      const i = y * w + x;
      d = mask[i] === feature ? 0 : d >= INF ? INF : d + 1;
      out[i] = d;
    }
    d = INF;
    for (let y = h - 1; y >= 0; y--) {
      const i = y * w + x;
      d = mask[i] === feature ? 0 : d >= INF ? INF : d + 1;
      if (d < out[i]!) out[i] = d;
    }
  }
  // 2. Zeilen: untere Hülle der Parabeln.
  for (let y = 0; y < h; y++) {
    const base = y * w;
    for (let x = 0; x < w; x++) {
      const d = out[base + x]!;
      g[x] = d >= INF ? INF : d * d;
    }
    let k = -1;
    for (let q = 0; q < w; q++) {
      const fq = g[q]!;
      if (fq >= INF) continue;
      if (k < 0) {
        k = 0; v[0] = q; z[0] = -INF; z[1] = INF;
        continue;
      }
      let s = 0;
      for (;;) {
        const p = v[k]!;
        s = (fq + q * q - (g[p]! + p * p)) / (2 * (q - p));
        if (s <= z[k]! && k > 0) k--;
        else break;
      }
      k++;
      v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    if (k < 0) {
      for (let x = 0; x < w; x++) out[base + x] = INF;
      continue;
    }
    let j = 0;
    for (let q = 0; q < w; q++) {
      while (z[j + 1]! < q) j++;
      const p = v[j]!;
      out[base + q] = (q - p) * (q - p) + g[p]!;
    }
  }
}

/** k-grösster Wert (k ab 1) – verändert `a` im Bereich [0, n). */
function kthLargest(a: Float32Array, n: number, k: number): number {
  let lo = 0;
  let hi = n - 1;
  const target = k - 1;
  while (lo < hi) {
    const pivot = a[(lo + hi) >> 1]!;
    let i = lo;
    let j = hi;
    while (i <= j) {
      while (a[i]! > pivot) i++;
      while (a[j]! < pivot) j--;
      if (i <= j) {
        const t = a[i]!; a[i] = a[j]!; a[j] = t;
        i++; j--;
      }
    }
    if (target <= j) hi = j;
    else if (target >= i) lo = i;
    else break;
  }
  return a[target]!;
}

export type ContourField = { band: Uint8Array; phase: Uint8Array };

/**
 * Rundet die Konturen der Stufen 1 … CORE_LEVEL−1. `band`: Farbstufe je
 * Bildpunkt (0 = trocken), `phase`: Phasencode je Bildpunkt. Die Eingaben
 * bleiben unverändert; ohne Niederschlag kommen sie selbst zurück.
 */
export function roundFieldContours(band: Uint8Array, phase: Uint8Array, w: number, h: number): ContourField {
  const n = w * h;
  // Umschliessendes Rechteck der schwachen Stufen samt Rand.
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    const base = y * w;
    for (let x = 0; x < w; x++) {
      if (band[base + x] === 0) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return { band, phase };
  x0 = Math.max(0, x0 - MARGIN); y0 = Math.max(0, y0 - MARGIN);
  x1 = Math.min(w - 1, x1 + MARGIN); y1 = Math.min(h - 1, y1 + MARGIN);
  const rw = x1 - x0 + 1;
  const rh = y1 - y0 + 1;
  const rn = rw * rh;

  const cls = new Uint8Array(rn);
  for (let y = 0; y < rh; y++) cls.set(band.subarray((y + y0) * w + x0, (y + y0) * w + x0 + rw), y * rw);

  const out = new Uint8Array(rn);
  const mask = new Uint8Array(rn);
  const din = new Float32Array(rn);
  const dout = new Float32Array(rn);
  const signed = new Float32Array(rn);
  const blurH = new Float32Array(rn);
  const idx = new Int32Array(rn);
  const score = new Float32Array(rn);
  const pick = new Float32Array(rn);
  const span = Math.max(rw, rh);
  const v = new Int32Array(span);
  const z = new Float32Array(span + 1);
  const g = new Float32Array(span);

  for (let level = 1; level < CORE_LEVEL; level++) {
    let count = 0;
    for (let i = 0; i < rn; i++) count += mask[i] = cls[i]! >= level ? 1 : 0;
    if (count === 0) break;
    if (count === rn) {
      out.fill(level);
      continue;
    }
    distSq(mask, 0, rw, rh, din, v, z, g);
    distSq(mask, 1, rw, rh, dout, v, z, g);
    for (let i = 0; i < rn; i++) signed[i] = mask[i] ? Math.sqrt(din[i]!) : -Math.sqrt(dout[i]!);
    // Waagrechter Durchgang des Gauss-Filters (Rand: nächster Wert).
    for (let y = 0; y < rh; y++) {
      const base = y * rw;
      for (let x = 0; x < rw; x++) {
        let s = 0;
        if (x >= RADIUS && x < rw - RADIUS) {
          for (let k = -RADIUS; k <= RADIUS; k++) s += KERNEL[k + RADIUS]! * signed[base + x + k]!;
        } else {
          for (let k = -RADIUS; k <= RADIUS; k++) {
            s += KERNEL[k + RADIUS]! * signed[base + Math.max(0, Math.min(rw - 1, x + k))]!;
          }
        }
        blurH[base + x] = s;
      }
    }
    // Senkrecht nur dort, wo die Zugehörigkeit offen ist: am Rand der Stufe.
    let m = 0;
    let deep = 0;
    const deepSq = DEEP * DEEP;
    const growSq = MAX_GROW * MAX_GROW;
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        const i = y * rw + x;
        if (mask[i]) {
          if (din[i]! > deepSq) {
            deep++;
            out[i] = level;
            continue;
          }
        } else if (dout[i]! > growSq) continue;
        let s = 0;
        for (let k = -RADIUS; k <= RADIUS; k++) {
          s += KERNEL[k + RADIUS]! * blurH[Math.max(0, Math.min(rh - 1, y + k)) * rw + x]!;
        }
        idx[m] = i;
        score[m] = s;
        m++;
      }
    }
    // Flächentreu: gleich viele Punkte wie zuvor, die mit dem höchsten Feldwert.
    const need = count - deep;
    if (need <= 0) continue;
    if (need >= m) {
      for (let j = 0; j < m; j++) out[idx[j]!] = level;
      continue;
    }
    pick.set(score.subarray(0, m));
    const t = kthLargest(pick, m, need);
    let left = need;
    for (let j = 0; j < m; j++) {
      if (score[j]! > t) { out[idx[j]!] = level; left--; }
    }
    for (let j = 0; j < m && left > 0; j++) {
      if (score[j] === t) { out[idx[j]!] = level; left--; }
    }
  }

  const nb = new Uint8Array(n);
  const np = new Uint8Array(phase);
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const i = y * rw + x;
      const src = cls[i]!;
      const val = src >= CORE_LEVEL ? src : out[i]!;
      if (val === 0) continue;
      const gi = (y + y0) * w + x + x0;
      nb[gi] = val;
      if (src !== 0) continue;
      // Neuer Randpunkt: Phase des nächsten ursprünglich nassen Punkts.
      let best = Infinity;
      for (let dy = -2; dy <= 2; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= rh) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= rw) continue;
          const d = dx * dx + dy * dy;
          if (d >= best || cls[yy * rw + xx] === 0) continue;
          best = d;
          np[gi] = phase[(yy + y0) * w + xx + x0]!;
        }
      }
    }
  }
  return { band: nb, phase: np };
}
