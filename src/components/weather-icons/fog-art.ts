/** Nebel-Symbole als SVG-Inhalt (viewBox 0 0 64 64) in den Farben des Icon-Sets; Client und Server-Renderer teilen sie. */
import type { FogKind } from '@/lib/fog-engine';

const V = {
  sun: 'var(--wx-sun)', sunCore: 'var(--wx-sun-core)', moon: 'var(--wx-moon)', moonShade: 'var(--wx-moon-shade)',
  cloud: 'var(--wx-cloud)', cloudShade: 'var(--wx-cloud-shade)', fog: 'var(--wx-fog)', snow: 'var(--wx-snow)', snowEdge: 'var(--wx-snow-edge)',
};

function sun(cx: number, cy: number, r: number): string {
  const len = r * 0.7, gap = r * 0.4, w = r * 0.35;
  const rays = [0, 45, 90, 135, 180, 225, 270, 315].map(deg => `<rect x="${cx - w / 2}" y="${cy - r - gap - len}" width="${w}" height="${len}" rx="${w / 2}" fill="${V.sun}" transform="rotate(${deg} ${cx} ${cy})"/>`).join('');
  return `${rays}<circle cx="${cx}" cy="${cy}" r="${r}" fill="${V.sun}"/><circle cx="${cx}" cy="${cy}" r="${r * 0.7}" fill="${V.sunCore}"/>`;
}

/** Gold-orange Mondsichel wie im übrigen Set (Maske aus zwei Kreisen). */
function moon(cx: number, cy: number, r: number): string {
  const id = `wx-fog-moon-${cx}-${cy}-${r}`;
  const disc = `cx="${cx}" cy="${cy}" r="${r}" mask="url(#${id})"`;
  return `<defs><mask id="${id}"><rect width="64" height="64" fill="white"/><circle cx="${cx + r * 0.55}" cy="${cy - r * 0.25}" r="${r * 0.95}" fill="black"/></mask></defs>`
    + `<circle ${disc} fill="${V.moon}"/><circle ${disc} fill="${V.moonShade}" opacity="0.5"/><circle ${disc} fill="none" stroke="${V.moonShade}" stroke-width="1.2"/>`;
}

function cloud(x: number, y: number, scale: number): string {
  return `<g transform="translate(${x} ${y}) scale(${scale})">`
    + `<path d="M -18 6 C -25 6 -27 -2 -22 -6 C -22 -12 -14 -14 -10 -10 C -7 -16 3 -16 6 -10 C 12 -13 20 -8 19 -2 C 24 -2 25 5 21 7 C 19 9 17 10 14 10 L -16 10 C -18 10 -19 9 -19 7 Z" fill="${V.cloud}" stroke="${V.cloudShade}" stroke-width="1" stroke-linejoin="round"/>`
    + `<path d="M -19 4 C -19 9 -17 11 -14 11 L 16 11 C 19 11 22 9 22 5 C 19 9 14 10 9 9 C 4 11 -3 11 -7 9 C -12 11 -17 10 -19 4 Z" fill="${V.cloudShade}"/></g>`;
}

/** Flache, geschlossene Schichtwolke: die Hochnebeldecke. */
function deck(): string {
  return `<path d="M 12 43 C 5 43 4 34 11 32 C 13 27 21 26 25 30 C 29 25 38 25 42 30 C 47 27 54 29 54 33 C 60 34 59 43 52 43 Z" fill="${V.cloud}" stroke="${V.cloudShade}" stroke-width="1" stroke-linejoin="round"/>`
    + `<path d="M 7 38 C 7 42 9 44 12 44 L 52 44 C 55 44 57 42 57 38 C 54 41 49 42 44 41 C 38 43 26 43 20 41 C 15 42 10 41 7 38 Z" fill="${V.cloudShade}"/>`;
}

/**
 * Weiche Dunstschwade statt harter Striche: geschichtete, halbtransparente Kapseln, die nach aussen länger, höher
 * und zarter werden. So läuft das Band an den Enden aus und Sonne oder Mond schimmern hindurch. Bewusst ohne
 * Verlauf oder Filter: gleiche IDs in versteckten Kopien und Safari-Filter in kleinen Stundenkacheln entfallen.
 */
function band([cx, y, len]: [number, number, number]): string {
  const steps = 12;
  return Array.from({ length: steps }, (_, i) => {
    const t = i / (steps - 1), w = len * (1 - 0.55 * t), h = 10 - 6.2 * t;
    return `<rect x="${(cx - w / 2).toFixed(2)}" y="${(y - h / 2).toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${(h / 2).toFixed(2)}" fill="${V.fog}" opacity="0.13"/>`;
  }).join('');
}

const bands = (list: [number, number, number][]): string => list.map(band).join('');

function crystal(x: number, y: number): string {
  const arm = (color: string, width: number) => [0, 60, 120].map(deg => `<line x1="-3.4" y1="0" x2="3.4" y2="0" stroke="${color}" stroke-width="${width}" stroke-linecap="round" transform="rotate(${deg})"/>`).join('');
  return `<g transform="translate(${x} ${y})">${arm(V.snowEdge, 2.6)}${arm(V.snow, 1.5)}</g>`;
}

/** Je Band: Mitte, Höhe, Länge. Die Bänder sind gegeneinander versetzt wie ziehende Schwaden. */
const FULL: [number, number, number][] = [[38, 40, 44], [27, 48, 46], [36, 56, 34]];

/** Sonne und Nebel gibt es nur am Tag; nachts steht dafür der Nebel mit Mondsichel. */
export function fogArt(kind: FogKind, isDay: boolean): string {
  // Nachts liegt die grosse Mondsichel hinter den Schwaden, am Tag die Wolke darüber.
  const night = moon(27, 24, 15) + bands([[41, 30, 40], [26, 40, 46], [37, 50, 34]]);
  switch (kind) {
    // Am Tag ohne Sonne: sie gehört zu «Sonne und Nebel». Nachts steht die Mondsichel über der Decke.
    case 'stratus': return (isDay ? '' : moon(32, 18, 11)) + deck() + bands([[35, 51, 44], [28, 58, 32]]);
    case 'fog-sun': return isDay ? sun(32, 24, 10) + bands([[39, 32, 40], [26, 42, 46], [36, 52, 34]]) : night;
    case 'fog-patches': return (isDay ? sun(22, 21, 8) : moon(22, 20, 10)) + bands([[43, 31, 30], [23, 43, 28], [44, 54, 26]]);
    case 'freezing-fog': return (isDay ? cloud(32, 24, 1) + bands([[38, 40, 44], [27, 48, 46]]) : moon(27, 22, 14) + bands([[41, 29, 40], [26, 39, 46]])) + crystal(24, 58) + crystal(40, 58);
    case 'fog': return isDay ? cloud(32, 24, 1) + bands(FULL) : night;
  }
}
