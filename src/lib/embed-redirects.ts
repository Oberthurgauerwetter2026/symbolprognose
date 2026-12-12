/** Frühere Einbettungsadressen: jede führt auf die passende Seite der Webseite, Unbekanntes auf die Startseite. */
const TARGETS = {
  lokal: "/karten/lokal",
  "lokal-suche": "/karten/lokal",
  lokalprognose: "/karten/lokal",
  "region-lokal": "/karten/region",
  radar: "/karten/radar",
  "widget-radar": "/karten/radar",
  niederschlag: "/karten/niederschlag",
  wind: "/karten/wind",
  "widget-wind": "/karten/wind",
  warnungen: "/karten/warnungen",
  "widget-warnungen": "/karten/warnungen",
  satellit: "/karten/satellit",
  "satellit-loop": "/karten/satellit",
  "stationen-extrem": "/karten/messwerte",
  ticker: "/ticker",
} as const;

export type LegacyEmbedTarget = (typeof TARGETS)[keyof typeof TARGETS] | "/";

export function legacyEmbedTarget(splat: string | undefined): LegacyEmbedTarget {
  const key = (splat ?? "").replace(/\/+$/, "");
  return Object.hasOwn(TARGETS, key) ? TARGETS[key as keyof typeof TARGETS] : "/";
}
