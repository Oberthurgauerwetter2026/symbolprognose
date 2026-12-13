import { z } from 'zod';
import { defaultNav, navSchema, normalizeNav } from './site-nav';

/** Anordnung der Startseiten-Kacheln (Handy und Desktop getrennt). Rein und getestet. */
export const TILE_IDS = ['radar', 'wind', 'warnungen', 'messwerte', 'stationen', 'satellit', 'summen', 'snowcast', 'region', 'ticker', 'bericht', 'webcams', 'galerie', 'wissenswertes', 'unterstuetzen', 'foto', 'kontakt', 'news', 'gaestebuch', 'weihnachten'] as const;
export type TileId = typeof TILE_IDS[number];
export const TILE_NAMES: Record<TileId, string> = { radar: 'Radar', wind: 'Windanimation', warnungen: 'Warnungen', messwerte: 'Live-Messwerte', stationen: 'Messwerte (Grafiken & Summen)', satellit: 'Satellit', summen: 'Niederschlagssummen', snowcast: 'Schneefallgrenze', region: 'Regionsprognose', ticker: 'Wetter-Ticker', bericht: 'Wetterbericht', webcams: 'Webcams', galerie: 'Galerie', wissenswertes: 'Wissenswertes', unterstuetzen: 'Unterstützen', foto: 'Foto / Video einsenden', kontakt: 'Kontakt', news: 'News', gaestebuch: 'Gästebuch', weihnachten: 'Weisse Weihnachten' };
/** Kacheln ohne eigene Seite: kein Menüeintrag in der Kopfzeile. */
export const PAGELESS_TILES: readonly TileId[] = ['weihnachten'];
/** Später hinzugekommene Kacheln, die in einer älteren Anordnung sichtbar zuoberst erscheinen, weil sie dort schon vorher fest standen. */
const LEADING_TILES: readonly TileId[] = ['weihnachten'];
const WIDTHS = ['small', 'half', 'full'] as const;
export const tileSchema = z.object({ id: z.enum(TILE_IDS), visible: z.boolean(), width: z.enum(WIDTHS) });
const tilesSchema = z.array(tileSchema).length(TILE_IDS.length).refine(items => new Set(items.map(item => item.id)).size === TILE_IDS.length);
/** Reiter der Handy-Startseite (gläserne Leiste unten). */
export const HOME_TABS = ['home', 'karten', 'region', 'mehr'] as const;
export type HomeTab = typeof HOME_TABS[number];
export type TabTiles = Record<HomeTab, TileId[]>;
/** Standard-Zuteilung; Wetterbericht und Ticker stehen bewusst auf Home und unter Region. */
export const TAB_TILES: Record<HomeTab, readonly TileId[]> = {
  home: ['weihnachten', 'radar', 'bericht', 'ticker'],
  karten: ['radar', 'wind', 'warnungen', 'messwerte', 'satellit', 'stationen', 'summen', 'region', 'snowcast'],
  region: ['webcams', 'galerie', 'ticker', 'bericht', 'news', 'foto'],
  mehr: ['unterstuetzen', 'wissenswertes', 'gaestebuch', 'kontakt'],
};
const tabList = z.array(z.enum(TILE_IDS)).max(TILE_IDS.length);
const tabsSchema = z.object({ home: tabList, karten: tabList, region: tabList, mehr: tabList });
/** Breite einer Kachel in einem einzelnen Handy-Reiter (zwei Spalten: halb oder ganz). */
export const TAB_WIDTHS = ['small', 'full'] as const;
export type TabWidth = typeof TAB_WIDTHS[number];
export type TabWidths = Record<HomeTab, Partial<Record<TileId, TabWidth>>>;
const widthMap = z.partialRecord(z.enum(TILE_IDS), z.enum(TAB_WIDTHS));
const tabWidthsSchema = z.object({ home: widthMap, karten: widthMap, region: widthMap, mehr: widthMap });
export const layoutSchema = z.object({ version: z.literal(2), mobile: tilesSchema, desktop: tilesSchema, tabs: tabsSchema, tabWidths: tabWidthsSchema, nav: navSchema, partnersOnHome: z.boolean(), newUntil: z.partialRecord(z.enum(TILE_IDS), z.string().datetime()).default({}) });
/** Auswahl in der Redaktion: so viele Tage trägt eine Kachel das Zeichen «Neu». */
export const NEW_DAYS = [7, 14, 30] as const;
export type NewUntil = Partial<Record<TileId, string>>;
export type Tile = z.infer<typeof tileSchema>;
export type TileLayout = z.infer<typeof layoutSchema>;
export type LayoutMode = 'mobile' | 'desktop';
export const LAYOUT_STORAGE = 'owt-tile-arrangement-v2';
/** Schlüssel der veröffentlichten Anordnung in den Seiteninhalten. */
export const LAYOUT_KEY = 'kacheln';

type Preset = [TileId, Tile['width'], boolean?];
// Handy: fester Standortblock zuoberst. Desktop: Regionskarte, Radar und Wetterbericht stehen fest über den Kacheln.
const MOBILE: Preset[] = [['weihnachten', 'full'], ['radar', 'full'], ['wind', 'small'], ['warnungen', 'small'], ['messwerte', 'small'], ['satellit', 'small'], ['stationen', 'full'], ['ticker', 'full'], ['bericht', 'full'], ['summen', 'small'], ['region', 'small'], ['snowcast', 'full'], ['webcams', 'small'], ['galerie', 'small'], ['wissenswertes', 'small', false], ['unterstuetzen', 'small', false], ['foto', 'small', false], ['kontakt', 'small', false], ['news', 'small', false], ['gaestebuch', 'small', false]];
const DESKTOP: Preset[] = [['weihnachten', 'half'], ['messwerte', 'small'], ['wind', 'small'], ['warnungen', 'small'], ['satellit', 'small'], ['summen', 'small'], ['snowcast', 'small'], ['stationen', 'half'], ['ticker', 'full'], ['webcams', 'half'], ['galerie', 'half'], ['radar', 'small', false], ['bericht', 'half', false], ['region', 'small', false], ['wissenswertes', 'small', false], ['unterstuetzen', 'small', false], ['foto', 'small', false], ['kontakt', 'small', false], ['news', 'small', false], ['gaestebuch', 'small', false]];
const make = (preset: Preset[]): Tile[] => preset.map(([id, width, visible = true]) => ({ id, width, visible }));

export function defaultLayout(): TileLayout {
  return { version: 2, mobile: make(MOBILE), desktop: make(DESKTOP), tabs: defaultTabs(), tabWidths: emptyTabWidths(), nav: defaultNav(), partnersOnHome: false, newUntil: {} };
}

/** Gespeicherte «Neu»-Fristen lesen; Unbekanntes und ungültige Daten entfallen. */
export function normalizeNewUntil(input: unknown): NewUntil {
  const map: NewUntil = {};
  if (!input || typeof input !== 'object') return map;
  for (const id of TILE_IDS) {
    const value = (input as Record<string, unknown>)[id];
    if (typeof value === 'string' && Number.isFinite(Date.parse(value))) map[id] = new Date(value).toISOString();
  }
  return map;
}

/** Trägt die Kachel jetzt das Zeichen «Neu»? Nach Ablauf der Frist verschwindet es von selbst. */
export function isNewTile(map: NewUntil, id: TileId, now: number): boolean {
  const until = map[id];
  return until !== undefined && Date.parse(until) > now;
}

/** Frist setzen (Tage ab jetzt) oder mit 0 entfernen. */
export function setNewTile(map: NewUntil, id: TileId, days: number, now: number): NewUntil {
  const next = { ...map };
  delete next[id];
  if (days > 0) next[id] = new Date(now + days * 86_400_000).toISOString();
  return next;
}

export function emptyTabWidths(): TabWidths {
  return { home: {}, karten: {}, region: {}, mehr: {} };
}

/** Gespeicherte Reiter-Breiten lesen; Unbekanntes entfällt, dann gilt die Standardbreite des Reiters. */
export function normalizeTabWidths(input: unknown): TabWidths {
  const widths = emptyTabWidths();
  if (!input || typeof input !== 'object') return widths;
  const stored = input as Partial<Record<HomeTab, unknown>>;
  for (const tab of HOME_TABS) {
    const map = stored[tab];
    if (!map || typeof map !== 'object') continue;
    for (const id of TILE_IDS) {
      const value = (map as Record<string, unknown>)[id];
      if (value === 'small' || value === 'full') widths[tab][id] = value;
    }
  }
  return widths;
}

/**
 * Breite einer Kachel in einem Handy-Reiter. Ohne eigene Angabe bleibt alles wie bisher:
 * Home zeigt ganze Breite, die übrigen Reiter die allgemeine Handy-Breite der Kachel.
 */
export function tabWidth(tab: HomeTab, tile: Pick<Tile, 'id' | 'width'>, widths: TabWidths): TabWidth {
  return widths[tab][tile.id] ?? (tab === 'home' || tile.width === 'full' ? 'full' : 'small');
}

export function defaultTabs(): TabTiles {
  return { home: [...TAB_TILES.home], karten: [...TAB_TILES.karten], region: [...TAB_TILES.region], mehr: [...TAB_TILES.mehr] };
}

/**
 * Gespeicherte Reiter-Zuteilung lesen. Eine Kachel ohne Reiter kehrt in ihren Standard-Reiter zurück:
 * auf dem Handy gibt es keine Fusszeile, also muss jede Rubrik über einen Reiter erreichbar bleiben.
 */
export function normalizeTabs(input: unknown): TabTiles {
  const base = defaultTabs();
  if (!input || typeof input !== 'object') return base;
  const stored = input as Partial<Record<HomeTab, unknown>>;
  const tabs = {} as TabTiles;
  for (const tab of HOME_TABS) {
    const list = stored[tab];
    tabs[tab] = Array.isArray(list) ? TILE_IDS.filter(id => list.includes(id)) : base[tab];
  }
  for (const id of TILE_IDS) {
    if (HOME_TABS.some(tab => tabs[tab].includes(id))) continue;
    const home = HOME_TABS.find(tab => tab !== 'home' && TAB_TILES[tab].includes(id)) ?? HOME_TABS.find(tab => TAB_TILES[tab].includes(id)) ?? 'mehr';
    tabs[home].push(id);
  }
  return tabs;
}

/** Kachel einem Reiter zuteilen oder entziehen; der letzte Reiter einer Kachel bleibt bestehen. */
export function toggleTabTile(tabs: TabTiles, tab: HomeTab, id: TileId): TabTiles {
  const has = tabs[tab].includes(id);
  if (has && !HOME_TABS.some(other => other !== tab && tabs[other].includes(id))) return tabs;
  return { ...tabs, [tab]: has ? tabs[tab].filter(item => item !== id) : [...tabs[tab], id] };
}

function normalizeTiles(input: unknown, fallback: Tile[]): Tile[] {
  if (!Array.isArray(input)) return fallback;
  const seen = new Set<TileId>();
  const kept = input.flatMap((item) => {
    const parsed = tileSchema.safeParse(item);
    if (!parsed.success || seen.has(parsed.data.id)) return [];
    seen.add(parsed.data.id);
    return [parsed.data];
  });
  if (!kept.length) return fallback;
  // Später hinzugekommene Kacheln hängen ausgeblendet an: eine gespeicherte Anordnung ändert sich nie von selbst.
  // Ausnahme: die Weihnachtskachel stand schon vorher fest zuoberst und bleibt dort sichtbar, bis die Redaktion sie verschiebt.
  const missing = fallback.filter(tile => !seen.has(tile.id));
  return [...missing.filter(tile => LEADING_TILES.includes(tile.id)), ...kept, ...missing.filter(tile => !LEADING_TILES.includes(tile.id)).map(tile => ({ ...tile, visible: false }))];
}

/** Gespeicherte Anordnung lesen; Unbrauchbares fällt auf die Standardanordnung zurück statt die Startseite zu leeren. */
export function normalizeLayout(input: unknown): TileLayout {
  const base = defaultLayout();
  const stored = input as { mobile?: unknown; desktop?: unknown; tabs?: unknown; tabWidths?: unknown; navHidden?: unknown; nav?: unknown; partnersOnHome?: unknown; newUntil?: unknown } | null;
  if (!stored || typeof stored !== 'object') return base;
  return { version: 2, mobile: normalizeTiles(stored.mobile, base.mobile), desktop: normalizeTiles(stored.desktop, base.desktop), tabs: normalizeTabs(stored.tabs), tabWidths: normalizeTabWidths(stored.tabWidths), nav: normalizeNav(stored.nav, stored.navHidden), partnersOnHome: stored.partnersOnHome === true, newUntil: normalizeNewUntil(stored.newUntil) };
}

/** Spalten einer Kachel: Handy hat zwei Spalten, Desktop vier. */
export function tileSpan(mode: LayoutMode, width: Tile['width']): number {
  if (mode === 'mobile') return width === 'full' ? 2 : 1;
  return width === 'full' ? 4 : width === 'half' ? 2 : 1;
}

export function moveTile(tiles: Tile[], id: TileId, target: TileId): Tile[] {
  const from = tiles.findIndex(tile => tile.id === id);
  const to = tiles.findIndex(tile => tile.id === target);
  if (from < 0 || to < 0 || from === to) return tiles;
  const next = [...tiles];
  const [item] = next.splice(from, 1);
  if (!item) return tiles;
  next.splice(to, 0, item);
  return next;
}
