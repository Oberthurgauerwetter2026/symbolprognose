import { z } from 'zod';

/** Anordnung der Startseiten-Kacheln (Handy und Desktop getrennt). Rein und getestet. */
export const TILE_IDS = ['radar', 'wind', 'warnungen', 'messwerte', 'stationen', 'satellit', 'summen', 'snowcast', 'region', 'ticker', 'bericht', 'webcams', 'galerie', 'wissenswertes', 'unterstuetzen', 'foto', 'kontakt', 'news', 'gaestebuch'] as const;
export type TileId = typeof TILE_IDS[number];
export const TILE_NAMES: Record<TileId, string> = { radar: 'Radar', wind: 'Windanimation', warnungen: 'Warnungen', messwerte: 'Live-Messwerte', stationen: 'Messwerte (Grafiken & Summen)', satellit: 'Satellit', summen: 'Regen & Schnee', snowcast: 'SnowCast', region: 'Regionsprognose', ticker: 'Wetter-Ticker', bericht: 'Wetterbericht', webcams: 'Webcams', galerie: 'Galerie', wissenswertes: 'Wissenswertes', unterstuetzen: 'Unterstützen', foto: 'Foto / Video einsenden', kontakt: 'Kontakt', news: 'News', gaestebuch: 'Gästebuch' };
/** Rubriken, die als Link in der Fusszeile stehen, solange sie nicht als Kachel sichtbar sind. */
export const FOOTER_TILES: readonly TileId[] = ['webcams', 'galerie', 'news', 'wissenswertes', 'gaestebuch', 'unterstuetzen', 'foto', 'kontakt'];
const WIDTHS = ['small', 'half', 'full'] as const;
export const tileSchema = z.object({ id: z.enum(TILE_IDS), visible: z.boolean(), width: z.enum(WIDTHS) });
const tilesSchema = z.array(tileSchema).length(TILE_IDS.length).refine(items => new Set(items.map(item => item.id)).size === TILE_IDS.length);
/** Reiter der Handy-Startseite (gläserne Leiste unten). */
export const HOME_TABS = ['home', 'karten', 'region', 'mehr'] as const;
export type HomeTab = typeof HOME_TABS[number];
export type TabTiles = Record<HomeTab, TileId[]>;
/** Standard-Zuteilung; Wetterbericht und Ticker stehen bewusst auf Home und unter Region. */
export const TAB_TILES: Record<HomeTab, readonly TileId[]> = {
  home: ['radar', 'bericht', 'ticker'],
  karten: ['radar', 'wind', 'warnungen', 'messwerte', 'satellit', 'stationen', 'summen', 'region', 'snowcast'],
  region: ['webcams', 'galerie', 'ticker', 'bericht', 'news', 'foto'],
  mehr: ['unterstuetzen', 'wissenswertes', 'gaestebuch', 'kontakt'],
};
const tabList = z.array(z.enum(TILE_IDS)).max(TILE_IDS.length);
const tabsSchema = z.object({ home: tabList, karten: tabList, region: tabList, mehr: tabList });
export const layoutSchema = z.object({ version: z.literal(2), mobile: tilesSchema, desktop: tilesSchema, tabs: tabsSchema, partnersOnHome: z.boolean() });
export type Tile = z.infer<typeof tileSchema>;
export type TileLayout = z.infer<typeof layoutSchema>;
export type LayoutMode = 'mobile' | 'desktop';
export const LAYOUT_STORAGE = 'owt-tile-arrangement-v2';
/** Schlüssel der veröffentlichten Anordnung in den Seiteninhalten. */
export const LAYOUT_KEY = 'kacheln';

type Preset = [TileId, Tile['width'], boolean?];
// Handy: fester Standortblock zuoberst. Desktop: Regionskarte, Radar und Wetterbericht stehen fest über den Kacheln.
const MOBILE: Preset[] = [['radar', 'full'], ['wind', 'small'], ['warnungen', 'small'], ['messwerte', 'small'], ['satellit', 'small'], ['stationen', 'full'], ['ticker', 'full'], ['bericht', 'full'], ['summen', 'small'], ['region', 'small'], ['snowcast', 'full'], ['webcams', 'small'], ['galerie', 'small'], ['wissenswertes', 'small', false], ['unterstuetzen', 'small', false], ['foto', 'small', false], ['kontakt', 'small', false], ['news', 'small', false], ['gaestebuch', 'small', false]];
const DESKTOP: Preset[] = [['messwerte', 'small'], ['wind', 'small'], ['warnungen', 'small'], ['satellit', 'small'], ['summen', 'small'], ['snowcast', 'small'], ['stationen', 'half'], ['ticker', 'full'], ['webcams', 'half'], ['galerie', 'half'], ['radar', 'small', false], ['bericht', 'half', false], ['region', 'small', false], ['wissenswertes', 'small', false], ['unterstuetzen', 'small', false], ['foto', 'small', false], ['kontakt', 'small', false], ['news', 'small', false], ['gaestebuch', 'small', false]];
const make = (preset: Preset[]): Tile[] => preset.map(([id, width, visible = true]) => ({ id, width, visible }));

export function defaultLayout(): TileLayout {
  return { version: 2, mobile: make(MOBILE), desktop: make(DESKTOP), tabs: defaultTabs(), partnersOnHome: false };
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
    const home = HOME_TABS.find(tab => tab !== 'home' && TAB_TILES[tab].includes(id)) ?? 'mehr';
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
  return [...kept, ...fallback.filter(tile => !seen.has(tile.id)).map(tile => ({ ...tile, visible: false }))];
}

/** Gespeicherte Anordnung lesen; Unbrauchbares fällt auf die Standardanordnung zurück statt die Startseite zu leeren. */
export function normalizeLayout(input: unknown): TileLayout {
  const base = defaultLayout();
  const stored = input as { mobile?: unknown; desktop?: unknown; tabs?: unknown; partnersOnHome?: unknown } | null;
  if (!stored || typeof stored !== 'object') return base;
  return { version: 2, mobile: normalizeTiles(stored.mobile, base.mobile), desktop: normalizeTiles(stored.desktop, base.desktop), tabs: normalizeTabs(stored.tabs), partnersOnHome: stored.partnersOnHome === true };
}

/** Spalten einer Kachel: Handy hat zwei Spalten, Desktop vier. */
export function tileSpan(mode: LayoutMode, width: Tile['width']): number {
  if (mode === 'mobile') return width === 'full' ? 2 : 1;
  return width === 'full' ? 4 : width === 'half' ? 2 : 1;
}

/** Rubriken, die in der Fusszeile bleiben, weil sie nicht als Kachel sichtbar sind. */
export function footerTiles(tiles: Tile[]): TileId[] {
  const shown = new Set(tiles.filter(tile => tile.visible).map(tile => tile.id));
  return FOOTER_TILES.filter(id => !shown.has(id));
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
