import type { Tile, TileId } from './tile-layout';

/** Reiter der Handy-Startseite (gläserne Leiste unten). Rein und getestet. */
export const HOME_TABS = ['home', 'karten', 'region', 'mehr'] as const;
export type HomeTab = typeof HOME_TABS[number];
export const HOME_TAB_NAMES: Record<HomeTab, string> = { home: 'Home', karten: 'Karten', region: 'Region', mehr: 'Mehr' };

/** Welche Kacheln zu welchem Reiter gehören; Wetterbericht und Ticker stehen bewusst auf Home und unter Region. */
export const TAB_TILES: Record<HomeTab, readonly TileId[]> = {
  home: ['radar', 'bericht', 'ticker'],
  karten: ['radar', 'wind', 'warnungen', 'messwerte', 'satellit', 'stationen', 'summen', 'region', 'snowcast'],
  region: ['webcams', 'galerie', 'ticker', 'bericht', 'news', 'foto'],
  mehr: ['unterstuetzen', 'wissenswertes', 'gaestebuch', 'kontakt'],
};

/** Unbekannte oder fehlende Angaben zeigen Home. */
export function parseHomeTab(value: unknown): HomeTab {
  return HOME_TABS.find(tab => tab === value) ?? 'home';
}

/**
 * Kacheln eines Reiters in der veröffentlichten Handy-Reihenfolge.
 * Home zeigt seine wenigen Kacheln in voller Breite und nur, solange sie in der
 * Anordnung sichtbar sind; die übrigen Reiter sind das vollständige Verzeichnis
 * und zeigen auch ausgeblendete Rubriken, weil es auf dem Handy keine Fusszeile mehr gibt.
 */
export function tabTiles(tiles: Tile[], tab: HomeTab): Tile[] {
  const ids = TAB_TILES[tab];
  const own = tiles.filter(tile => ids.includes(tile.id));
  if (tab !== 'home') return own.map(tile => ({ ...tile, visible: true }));
  const shown = own.filter(tile => tile.visible);
  return (shown.length ? shown : own).map(tile => ({ ...tile, visible: true, width: 'full' as const }));
}
