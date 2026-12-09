/**
 * Speicherfenster der Testvariante «Natürlich – Hybrid» (rein, getestet).
 * Statt alle Bilder des Films als Grafiktexturen zu halten, bleiben nur die
 * Bilder rund um die gezeigte Zeit geladen: weit voraus (die Wiedergabe läuft
 * vorwärts und beginnt am Ende wieder vorn), wenig zurück. Alles andere wird
 * freigegeben und bei Bedarf aus dem Browser-Zwischenspeicher neu aufgebaut.
 */

/** Schritte voraus, die als Textur bereitstehen (bei 4× sind das gut 1,5 s Film). */
export const TEXTURE_AHEAD = 40;
/** Schritte zurück, damit kurzes Zurückziehen des Zeitreglers nicht nachlädt. */
export const TEXTURE_BEHIND = 8;

/**
 * Adressen der Bilder, die um den Schritt `index` geladen sein sollen, in
 * Ladereihenfolge: gezeigter Schritt, dann vorwärts (über das Filmende hinaus
 * wieder von vorn), zuletzt rückwärts. Jede Adresse erscheint einmal.
 */
export function textureWindow(
  stepUrls: readonly (readonly (string | null | undefined)[])[],
  index: number,
  ahead: number = TEXTURE_AHEAD,
  behind: number = TEXTURE_BEHIND,
): string[] {
  const n = stepUrls.length;
  if (n === 0) return [];
  const at = Math.max(0, Math.min(n - 1, Math.floor(index)));
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (i: number) => {
    for (const u of stepUrls[i] ?? []) {
      if (u && !seen.has(u)) {
        seen.add(u);
        out.push(u);
      }
    }
  };
  const span = Math.min(ahead, n - 1);
  for (let k = 0; k <= span; k++) add((at + k) % n);
  for (let k = 1; k <= behind && at - k >= 0; k++) add(at - k);
  return out;
}

/** Geladene Adressen, die nicht mehr zum Fenster gehören und freigegeben werden. */
export function outsideWindow(loaded: Iterable<string>, window: readonly string[]): string[] {
  const keep = new Set(window);
  const out: string[] = [];
  for (const u of loaded) if (!keep.has(u)) out.push(u);
  return out;
}

export type FrameRate = { fps: number; slow: number; frames: number };

/** Bildrate aus aufeinanderfolgenden Zeichenzeiten; Pausen über 250 ms zählen nicht als Bild. */
export function frameRate(times: readonly number[]): FrameRate {
  let sum = 0;
  let count = 0;
  let slow = 0;
  for (let i = 1; i < times.length; i++) {
    const d = (times[i] ?? 0) - (times[i - 1] ?? 0);
    if (d <= 0 || d > 250) continue;
    sum += d;
    count++;
    if (d > 34) slow++;
  }
  return { fps: count > 0 ? Math.round(1000 / (sum / count)) : 0, slow, frames: count };
}
