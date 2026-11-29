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
export const layoutSchema = z.object({ version: z.literal(2), mobile: tilesSchema, desktop: tilesSchema });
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
  return { version: 2, mobile: make(MOBILE), desktop: make(DESKTOP) };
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
  const stored = input as { mobile?: unknown; desktop?: unknown } | null;
  if (!stored || typeof stored !== 'object') return base;
  return { version: 2, mobile: normalizeTiles(stored.mobile, base.mobile), desktop: normalizeTiles(stored.desktop, base.desktop) };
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
