import { pageUrl } from './seo';

/** Öffentliche Produkte mit einem automatisch aktualisierten Titel- und Teilungsbild. */
export const MAP_PREVIEWS = {
  radar: { path: '/karten/radar', title: 'Niederschlagsradar' },
  region: { path: '/karten/region', title: 'Wetterkarte Region' },
  lokal: { path: '/karten/lokal', title: 'Lokalprognose' },
  wind: { path: '/karten/wind', title: 'Windprognose' },
  niederschlag: { path: '/karten/niederschlag', title: 'Niederschlag und Neuschnee' },
  satellit: { path: '/karten/satellit', title: 'Satellitenbild' },
  warnungen: { path: '/karten/warnungen', title: 'Wetterwarnungen' },
  messwerte: { path: '/karten/messwerte', title: 'Live-Messwerte' },
  stationen: { path: '/karten/stationen', title: 'Messwerte – Grafiken und Summen' },
  bodendruck: { path: '/karten/bodendruck', title: 'Bodendruckkarte Europa' },
  schneefallgrenze: { path: '/schneefallgrenze', title: 'Schneefallgrenze' },
} as const;

export type MapPreviewId = keyof typeof MAP_PREVIEWS;
export const MAP_PREVIEW_IDS = Object.keys(MAP_PREVIEWS) as MapPreviewId[];

export function isMapPreviewId(value: string): value is MapPreviewId {
  return value in MAP_PREVIEWS;
}

/** Stabile Adresse; der Inhalt wird halbstündlich ohne Adresswechsel ersetzt. */
export const mapPreviewPath = (id: MapPreviewId) => `/api/public/map-preview/${id}.jpg`;
export const mapPreviewUrl = (id: MapPreviewId) => pageUrl(mapPreviewPath(id));

/** Gemeinsame Metadaten für Linkvorschauen; der allgemeine Auftritt behält sein Markenlogo. */
export function mapPreviewMeta(id: MapPreviewId, alt = `${MAP_PREVIEWS[id].title} · aktuelles Kartenbild`) {
  const url = mapPreviewUrl(id);
  return [
    { property: 'og:image', content: url },
    { property: 'og:image:width', content: '1200' },
    { property: 'og:image:height', content: '630' },
    { property: 'og:image:type', content: 'image/jpeg' },
    { property: 'og:image:alt', content: alt },
    { name: 'twitter:image', content: url },
    { name: 'twitter:image:alt', content: alt },
  ];
}
