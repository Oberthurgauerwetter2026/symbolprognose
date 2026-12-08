// Bewegte Flocken und Tropfen über dem Radar: reine Regeln, wo welches
// Teilchen sichtbar ist. Die Zeichenebene liegt in
// components/maps/precip-particles-layer.tsx.

export const PHASE_DRY = 0;
export const PHASE_RAIN = 1;
export const PHASE_SLEET = 2;
export const PHASE_SNOW = 3;
export const PHASE_FZRA = 4;

export type ParticleKind = "flake" | "drop";

/** Grobes Abbild der gezeichneten Niederschlagsfläche (ein Feld ≈ 6–8 px). */
export type PrecipMask = {
  w: number;
  h: number;
  viewW: number;
  viewH: number;
  data: Uint8Array;
  /** Enthält mindestens ein nasses Feld. */
  any: boolean;
};

export function createMask(viewW: number, viewH: number, cellPx: number): PrecipMask {
  const w = Math.max(1, Math.ceil(viewW / cellPx));
  const h = Math.max(1, Math.ceil(viewH / cellPx));
  return { w, h, viewW, viewH, data: new Uint8Array(w * h), any: false };
}

/** Stärke in drei Stufen: schwach, mässig, kräftig. */
export function intensityLevel(mmh: number): 0 | 1 | 2 {
  return mmh >= 4 ? 2 : mmh >= 1 ? 1 : 0;
}

export function maskCode(phase: number, mmh: number): number {
  if (phase === PHASE_DRY) return 0;
  return phase | (intensityLevel(mmh) << 3);
}

export function maskAt(mask: PrecipMask, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= mask.viewW || y >= mask.viewH) return 0;
  const mx = Math.min(mask.w - 1, Math.floor((x / mask.viewW) * mask.w));
  const my = Math.min(mask.h - 1, Math.floor((y / mask.viewH) * mask.h));
  return mask.data[my * mask.w + mx] ?? 0;
}

const DENSITY = [0.6, 0.8, 1] as const;

/**
 * Flocken nur über Schnee, Tropfen nur über Regen und Glatteisregen; im
 * Schneeregen teilen sich beide die Fläche je zur Hälfte. Über trockenem
 * Gebiet erscheint nie ein Teilchen. `seed` (0–1) dünnt schwachen
 * Niederschlag aus.
 */
export function particleShows(kind: ParticleKind, code: number, seed: number, index: number): boolean {
  const phase = code & 7;
  if (phase === PHASE_DRY) return false;
  const density = DENSITY[Math.min(2, code >> 3)] ?? 1;
  if (seed >= density) return false;
  if (phase === PHASE_SLEET) return kind === "flake" ? (index & 1) === 1 : (index & 1) === 0;
  if (kind === "flake") return phase === PHASE_SNOW;
  return phase === PHASE_RAIN || phase === PHASE_FZRA;
}

/** Gemeinsame Ablage: die sichtbare Niederschlagsebene meldet ihr Abbild. */
export type PrecipMaskStore = {
  mask: PrecipMask | null;
  owner: object | null;
  onChange: (() => void) | null;
  publish(owner: object, mask: PrecipMask | null): void;
  clear(owner: object): void;
};

export function createMaskStore(): PrecipMaskStore {
  const store: PrecipMaskStore = {
    mask: null,
    owner: null,
    onChange: null,
    publish(owner, mask) {
      store.owner = owner;
      store.mask = mask;
      store.onChange?.();
    },
    clear(owner) {
      if (store.owner !== owner) return;
      store.owner = null;
      store.mask = null;
      store.onChange?.();
    },
  };
  return store;
}
