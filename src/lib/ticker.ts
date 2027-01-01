/** Ticker: Produktkatalog und reine Regeln (getestet). */
export const SITE = "https://oberthurgauer-wetter.lovable.app";

export interface TickerProduct { id: string; label: string; group: string; path: string; hint: string; embed?: string; image?: string; site?: string }

/** Öffentliche Webseite, auf der die Karten eingebunden sind. */
export const WEB = "https://www.oberthurgauerwetter.ch";

const AMR = "https://oberthurgauerwetter2026.lovable.app";
const W = [12, 24, 48, 72] as const;
const sums = (m: "rain" | "snow", p: "past" | "future", name: string, hint: string): TickerProduct[] =>
  W.map((h) => ({ id: `${m}-${p}-${h}`, label: `${name} ${h} h`, group: `${name}`, path: `/karten/niederschlag?p=${p}&m=${m}&h=${h}`, embed: `/vorschau/niederschlag?p=${p}&m=${m}&h=${h}&clean=1`, hint }));

const windMaximums = (): TickerProduct[] =>
  W.map((h) => ({
    id: h === 24 ? "wind-max" : `wind-max-${h}`,
    label: `Stärkste Böen nächste ${h} h`,
    group: "Stärkste Böen",
    path: `/karten/wind?max=${h}`,
    embed: `/vorschau/wind?clean=1&max=${h}`,
    hint: "z. B. Säntis bis 110 km/h",
  }));

/** Alle Karten aus allen Projekten. Pfade mit https:// verlinken direkt in andere Projekte. */
export const TICKER_PRODUCTS: TickerProduct[] = [
  ...sums("rain", "past", "Regensumme gefallen", "z. B. bis 18 mm"),
  ...sums("snow", "past", "Neuschnee gefallen", "z. B. bis 15 cm"),
  ...sums("rain", "future", "Regensumme Prognose", "z. B. bis 25 mm"),
  ...sums("snow", "future", "Neuschnee Prognose", "z. B. bis 10 cm"),
  { id: "wetterbericht", label: "Wetterbericht", group: "Karten", path: "/", site: WEB + "/wetterbericht/", hint: "z. B. Aktueller Bericht aufgeschaltet" },
  { id: "radar", label: "Radar", group: "Karten", path: "/karten/radar", embed: "/vorschau/radar?clean=1",  hint: "z. B. Schauer ziehen ostwärts" },
  { id: "temperatur", label: "Regionskarte", group: "Karten", path: "/karten/region", embed: "/embed/region?clean=1", hint: "z. B. Amriswil −3.4 °C" },
  { id: "wind", label: "Wind", group: "Karten", path: "/karten/wind", embed: "/vorschau/wind?clean=1", hint: "z. B. Böen bis 75 km/h" },
  ...windMaximums(),
  ...W.map((h): TickerProduct => ({
    id: `gust-past-${h}`, label: `Stärkste Böen vergangene ${h} h`, group: 'Gemessene Böen',
    path: `/karten/messwerte?stat=gust&h=${h}`, embed: `/vorschau/stationen-extrem?stat=gust&h=${h}&clean=1`,
    hint: 'Gemessene Böenspitzen der Wetterstationen in km/h',
  })),
  { id: "satellit", label: "Satellitenbild", group: "Karten", path: "/karten/satellit", embed: "/vorschau/satellit-loop?clean=1",  hint: "z. B. Hochnebel bis 900 m" },
  { id: "bodendruck", label: "Bodendruck", group: "Karten", path: "/karten/bodendruck", image: "/api/public/maps/europe-pressure.svg", hint: "z. B. Tief über der Nordsee" },
  { id: "warnungen", label: "Warnungen", group: "Karten", path: "/karten/warnungen", embed: "/vorschau/warnungen?clean=1",  site: WEB + "/karten/warnungen", hint: "z. B. Stufe 2 Glätte" },
  { id: "lokal", label: "Lokalprognose", group: "Karten", path: "/karten/lokal", embed: "/vorschau/lokalprognose",  hint: "z. B. morgen sonnig, 8 °C" },
  { id: "temp-current", label: "Aktuelle Temperaturen (Live)", group: "Messwerte", path: "/karten/messwerte?stat=current", embed: "/vorschau/stationen-extrem?stat=current&clean=1", hint: "z. B. Amriswil 2.1 °C" },
  { id: "gust-today", label: "Stärkste Windböen heute (km/h)", group: "Messwerte", path: "/karten/messwerte?stat=gust", embed: "/vorschau/stationen-extrem?stat=gust&clean=1", hint: "z. B. Böen bis 68 km/h" },
  { id: "rain-today", label: "Gesamtniederschlag heute (mm)", group: "Messwerte", path: "/karten/messwerte?stat=rain", embed: "/vorschau/stationen-extrem?stat=rain&clean=1", hint: "z. B. Amriswil 12.4 mm" },
  { id: "temp-min", label: "Tiefsttemperaturen heute", group: "Messwerte", path: "/karten/messwerte?stat=min", embed: "/vorschau/stationen-extrem?stat=min&clean=1", hint: "z. B. Opfershofen −3.1 °C" },
  { id: "temp-max", label: "Höchsttemperaturen heute", group: "Messwerte", path: "/karten/messwerte?stat=max", embed: "/vorschau/stationen-extrem?stat=max&clean=1", hint: "z. B. Uttwil 3.2 °C" },
  { id: "hub-karte", label: "Live-Stationskarte", group: "Messwerte", path: "/karten/messwerte", embed: "/vorschau/stationen-extrem?stat=current&clean=1", hint: "z. B. Amriswil 2.1 °C" },
  { id: "hub-dashboard", label: "Grafiken & Summen der Stationen", group: "Messwerte", path: "/karten/stationen?tab=summen", hint: "z. B. Böen 68 km/h" },
  { id: "amr-prognose", label: "Amriswil 10-Tage", group: "Amriswil Weather Watch", path: AMR + "/", embed: AMR + "/",  hint: "z. B. ab Sonntag kälter" },
];

const LEGACY: Record<string, string> = {
  regensumme: "rain-past-24", neuschnee: "snow-past-24", "regen-prognose": "rain-future-24", "schnee-prognose": "snow-future-24",
};
/** Passende WordPress-Unterseite zuerst; sonst die unveränderte Grossansicht mit allen Auswahlparametern. */
export const productUrl = (p: TickerProduct) => p.site ?? (p.path.startsWith("http") ? p.path : SITE + p.path);
/** Optionaler Link: nur http(s), sonst null. */
export function cleanLink(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim();
  if (!t) return null;
  try { const u = new URL(/^https?:\/\//i.test(t) ? t : "https://" + t); return u.protocol.startsWith("http") ? u.toString() : null; } catch { return null; }
}
/** Eigene Adressen, unter denen ein Beitrag verlinkt sein kann. */
const OWN_HOSTS = ["oberthurgauerwetter.ch", "www.oberthurgauerwetter.ch", "oberthurgauer-wetter.lovable.app"];
export type TickerArticleKind = "news" | "wissen";
export interface TickerArticle { kind: TickerArticleKind; slug: string; title: string; cover: string | null }
/** Adresse eines Beitrags aus News oder Wissenswertes auf der Hauptadresse. */
export const articleLink = (kind: TickerArticleKind, slug: string) => `https://oberthurgauerwetter.ch/${kind === "news" ? "news" : "wissenswertes"}/${slug}`;
/** Erkennt im Link einer Meldung einen eigenen Beitrag; fremde Adressen und andere Seiten ergeben null. */
export function articleRef(link: string | null | undefined): { kind: TickerArticleKind; slug: string } | null {
  if (!link) return null;
  try {
    const url = new URL(link);
    if (!OWN_HOSTS.includes(url.hostname)) return null;
    const found = url.pathname.match(/^\/(news|wissenswertes)\/([a-z0-9-]{1,80})\/?$/);
    const slug = found?.[2];
    return slug ? { kind: found?.[1] === "news" ? "news" : "wissen", slug } : null;
  } catch { return null; }
}
/** Live-Vorschau: Bild-URL oder einbettbare Seite. */
export const productPreview = (p: TickerProduct) =>
  p.image ? { kind: "image" as const, src: p.image } : p.embed ? { kind: "frame" as const, src: p.embed } : null;
export const productGroups = () => [...new Set(["Karten", "Messwerte", "Stärkste Böen", "Gemessene Böen", ...TICKER_PRODUCTS.map((p) => p.group)])];

/** Anhang-Reihenfolge bestimmt auch das kleine Vorschaubild; Grenzen bleiben unverändert. */
export function moveTickerProduct(ids: string[], id: string, direction: -1 | 1): string[] {
  const index = ids.indexOf(id), target = index + direction;
  if (index < 0 || target < 0 || target >= ids.length) return ids;
  const next = [...ids];
  next.splice(index, 1);
  next.splice(target, 0, id);
  return next;
}

export const productById = (id: string | null | undefined) =>
  TICKER_PRODUCTS.find((p) => p.id === (LEGACY[id ?? ""] ?? id)) ?? null;

/** Ticker verschwindet, wenn die neueste Meldung älter als 24 h ist. */
export const TICKER_MAX_AGE_MS = 24 * 3600_000;
export const MAX_BODY = 280;

export function visiblePosts<T extends { created_at: string }>(posts: T[], nowMs: number): T[] {
  const sorted = [...posts].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  if (!sorted.length || nowMs - Date.parse(sorted[0].created_at) > TICKER_MAX_AGE_MS) return [];
  return sorted;
}

/** Seitenleisten-Widget: nur die neuesten drei Meldungen sichtbar, Rest hinter «weitere …». */
export const WIDGET_VISIBLE = 3;
export function widgetSplit<T>(posts: T[]): { shown: T[]; rest: T[] } {
  return { shown: posts.slice(0, WIDGET_VISIBLE), rest: posts.slice(WIDGET_VISIBLE) };
}

/** Mehrere Karten pro Meldung: kommagetrennte IDs, nur bekannte, ohne Duplikate. */
export function productIds(raw: string | null | undefined): string[] {
  return [...new Set((raw ?? "").split(",").map((s) => s.trim()).filter((id) => !!productById(id)))];
}

/** Kleine Vorschau der geschlossenen Meldung: erste Karte in gespeicherter Reihenfolge. */
export function firstTickerProduct(raw: string | null | undefined): TickerProduct | null {
  return productById(productIds(raw)[0]);
}
