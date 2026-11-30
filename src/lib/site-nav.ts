import type { TileId } from './tile-layout';

/**
 * Navigation der Desktop-Kopfzeile: jede Rubrik steht in genau einer Gruppe.
 * Rein und getestet, damit eine neue Rubrik nicht ohne Weg in der Kopfzeile bleibt.
 */
export const SITE_NAV = [
  { name: 'Karten', items: [
    { id: 'radar', to: '/karten/radar', name: 'Niederschlagsradar' },
    { id: null, to: '/karten/lokal', name: 'Lokalprognose' },
    { id: 'region', to: '/karten/region', name: 'Regionsprognose' },
    { id: 'warnungen', to: '/karten/warnungen', name: 'Warnungen' },
    { id: 'messwerte', to: '/karten/messwerte', name: 'Live-Messwerte' },
    { id: 'stationen', to: '/karten/stationen', name: 'Grafiken & Summen' },
    { id: 'wind', to: '/karten/wind', name: 'Windanimation' },
    { id: 'satellit', to: '/karten/satellit', name: 'Satellit' },
    { id: 'summen', to: '/karten/niederschlag', name: 'Regen & Schnee' },
    { id: 'snowcast', to: '/vertikalschnitt', name: 'SnowCast' },
  ] },
  { name: 'Region', items: [
    { id: 'bericht', to: '/wetterbericht', name: 'Wetterbericht' },
    { id: 'ticker', to: '/ticker', name: 'Wetter-Ticker' },
    { id: 'webcams', to: '/webcams', name: 'Webcams' },
    { id: 'galerie', to: '/galerie', name: 'Galerie' },
    { id: 'news', to: '/news', name: 'News' },
    { id: 'foto', to: '/foto-einsenden', name: 'Foto / Video einsenden' },
  ] },
  { name: 'Mehr', items: [
    { id: 'wissenswertes', to: '/wissenswertes', name: 'Wissenswertes' },
    { id: 'unterstuetzen', to: '/unterstuetzen', name: 'Unterstützen' },
    { id: 'gaestebuch', to: '/gaestebuch', name: 'Gästebuch' },
    { id: 'kontakt', to: '/kontakt', name: 'Kontakt' },
    { id: null, to: '/impressum', name: 'Impressum' },
  ] },
] as const satisfies readonly { name: string; items: readonly { id: TileId | null; to: string; name: string }[] }[];

/**
 * Menü-Sichtbarkeit hat einen eigenen Schalter je Rubrik (veröffentlichte `navHidden`), unabhängig
 * von den Kacheln: eine Rubrik ohne Kachel bleibt im Menü, bis sie dort ausdrücklich ausgeblendet wird.
 */
export function visibleSiteNav(hidden: readonly TileId[]) {
  const off = new Set<TileId>(hidden);
  return SITE_NAV.map(group => ({
    name: group.name,
    items: group.items.filter(item => item.id === null || !off.has(item.id)),
  })).filter(group => group.items.length > 0);
}
