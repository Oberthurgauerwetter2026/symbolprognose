import { emptyTabWidths, HOME_TABS, TAB_TILES, tabWidth, type HomeTab, type TabWidths, type Tile, type TileId } from './tile-layout';

export { HOME_TABS, TAB_TILES, type HomeTab };
/** Namen der Reiter der Handy-Startseite. Rein und getestet. */
export const HOME_TAB_NAMES: Record<HomeTab, string> = { home: 'Home', karten: 'Karten', region: 'Region', mehr: 'Mehr' };

/** Unbekannte oder fehlende Angaben zeigen Home. */
export function parseHomeTab(value: unknown): HomeTab {
  return HOME_TABS.find(tab => tab === value) ?? 'home';
}

/**
 * Kacheln eines Reiters in der veröffentlichten Handy-Reihenfolge; die Zuteilung legt die Redaktion fest.
 * Die Breite legt die Redaktion pro Reiter fest (Standard: Home ganze Breite). Home zeigt seine Kacheln nur, solange sie in der
 * Anordnung sichtbar sind; die übrigen Reiter sind das vollständige Verzeichnis
 * und zeigen auch ausgeblendete Rubriken, weil es auf dem Handy keine Fusszeile mehr gibt.
 */
export function tabTiles(tiles: Tile[], tab: HomeTab, tabs: Record<HomeTab, readonly TileId[]> = TAB_TILES, widths: TabWidths = emptyTabWidths()): Tile[] {
  const ids = tabs[tab];
  const own = tiles.filter(tile => ids.includes(tile.id));
  const sized = (tile: Tile): Tile => ({ ...tile, visible: true, width: tabWidth(tab, tile, widths) });
  if (tab !== 'home') return own.map(sized);
  const shown = own.filter(tile => tile.visible);
  return (shown.length ? shown : own).map(sized);
}
