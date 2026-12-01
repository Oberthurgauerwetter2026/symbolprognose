import { SITE_URL } from "./site-url";

/** Öffentliche Adresse einer Seite auf der Hauptdomain. */
export function pageUrl(path: string): string {
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

/** og:url der Seite selbst; gehört in `meta` der jeweiligen Route. */
export const ogUrl = (path: string) => ({ property: "og:url", content: pageUrl(path) });

/** Kanonische Adresse; nur in `links` der Blattroute, nie im Root (Links werden nicht dedupliziert). */
export const canonicalLink = (path: string) => ({ rel: "canonical", href: pageUrl(path) });

const PUBLISHER = {
  "@type": "Organization",
  name: "Oberthurgauer Wetter",
  url: `${SITE_URL}/`,
  logo: `${SITE_URL}/icon-512.png`,
};

/** Seitenweite Angaben für Suchmaschinen: Website und Herausgeber. */
export function siteJsonLd(): string {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: `${SITE_URL}/`,
        name: "Oberthurgauer Wetter",
        description: "Wetter für den Oberthurgau und den Bodensee: Messwerte, Radar, Prognosen und Warnungen.",
        inLanguage: "de-CH",
        publisher: { "@id": `${SITE_URL}/#organization` },
      },
      {
        ...PUBLISHER,
        "@id": `${SITE_URL}/#organization`,
        areaServed: { "@type": "AdministrativeArea", name: "Oberthurgau, Kanton Thurgau, Schweiz" },
      },
    ],
  });
}

/** Artikelangaben für News und Wissenswertes. */
export function articleJsonLd(input: {
  path: string;
  type: "NewsArticle" | "Article";
  title: string;
  summary?: string | null;
  cover?: string | null;
  published?: string | null;
  updated?: string | null;
}): string {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": input.type,
    headline: input.title.slice(0, 110),
    ...(input.summary ? { description: input.summary } : {}),
    ...(input.cover ? { image: [input.cover] } : {}),
    ...(input.published ? { datePublished: input.published } : {}),
    ...(input.updated ? { dateModified: input.updated } : {}),
    inLanguage: "de-CH",
    mainEntityOfPage: pageUrl(input.path),
    author: PUBLISHER,
    publisher: PUBLISHER,
  });
}
