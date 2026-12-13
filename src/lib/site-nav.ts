import { z } from 'zod';
import type { TileId } from './tile-layout';

/** Die drei Aufklappmenüs der Desktop-Kopfzeile. */
export const NAV_GROUPS = ['karten', 'region', 'mehr'] as const;
export type NavGroupId = typeof NAV_GROUPS[number];
export const NAV_GROUP_NAMES: Record<NavGroupId, string> = { karten: 'Karten', region: 'Region', mehr: 'Mehr' };

/**
 * Seiten der Desktop-Navigation mit ihrem Standard-Menü: jede Rubrik steht genau einmal.
 * Rein und getestet, damit eine neue Rubrik nicht ohne Weg in der Kopfzeile bleibt.
 */
export const SITE_NAV = [
  { id: 'karten', items: [
    { key: 'radar', id: 'radar', to: '/karten/radar', name: 'Niederschlagsradar' },
    { key: 'lokal', id: null, to: '/karten/lokal', name: 'Lokalprognose' },
    { key: 'region', id: 'region', to: '/karten/region', name: 'Regionsprognose' },
    { key: 'warnungen', id: 'warnungen', to: '/karten/warnungen', name: 'Warnungen' },
    { key: 'messwerte', id: 'messwerte', to: '/karten/messwerte', name: 'Live-Messwerte' },
    { key: 'stationen', id: 'stationen', to: '/karten/stationen', name: 'Grafiken & Summen' },
    { key: 'klima', id: null, to: '/klimamonitor', name: 'Klimamonitor' },
    { key: 'wind', id: 'wind', to: '/karten/wind', name: 'Windanimation' },
    { key: 'satellit', id: 'satellit', to: '/karten/satellit', name: 'Satellit' },
    { key: 'summen', id: 'summen', to: '/karten/niederschlag', name: 'Niederschlagssummen' },
    { key: 'snowcast', id: 'snowcast', to: '/schneefallgrenze', name: 'Schneefallgrenze' },
  ] },
  { id: 'region', items: [
    { key: 'bericht', id: 'bericht', to: '/wetterbericht', name: 'Wetterbericht' },
    { key: 'ticker', id: 'ticker', to: '/ticker', name: 'Wetter-Ticker' },
    { key: 'webcams', id: 'webcams', to: '/webcams', name: 'Webcams' },
    { key: 'galerie', id: 'galerie', to: '/galerie', name: 'Galerie' },
    { key: 'news', id: 'news', to: '/news', name: 'News' },
    { key: 'foto', id: 'foto', to: '/foto-einsenden', name: 'Foto / Video einsenden' },
  ] },
  { id: 'mehr', items: [
    { key: 'wissenswertes', id: 'wissenswertes', to: '/wissenswertes', name: 'Wissenswertes' },
    { key: 'unterstuetzen', id: 'unterstuetzen', to: '/unterstuetzen', name: 'Unterstützen' },
    { key: 'gaestebuch', id: 'gaestebuch', to: '/gaestebuch', name: 'Gästebuch' },
    { key: 'kontakt', id: 'kontakt', to: '/kontakt', name: 'Kontakt' },
    { key: 'impressum', id: null, to: '/impressum', name: 'Impressum' },
  ] },
] as const satisfies readonly { id: NavGroupId; items: readonly { key: string; id: TileId | null; to: string; name: string }[] }[];

export type NavPage = typeof SITE_NAV[number]['items'][number];
const PAGES = new Map<string, NavPage>(SITE_NAV.flatMap(group => group.items.map(item => [item.key, item] as const)));
export const navPage = (key: string): NavPage | undefined => PAGES.get(key);

/** Das Impressum bleibt immer erreichbar: die Fusszeile trägt keine Links mehr. */
export const NAV_LOCKED = 'impressum';
/** Der Klimamonitor steht erst nach seiner Freigabe im Menü der Besucher (station-records-release.ts). */
export const NAV_CLIMATE = 'klima';
export const NAV_LABEL_MAX = 40;
export const NAV_HREF_MAX = 300;
export const NAV_CUSTOM_MAX = 12;
const CUSTOM_PREFIX = 'x-';
export const isCustomNav = (key: string) => key.startsWith(CUSTOM_PREFIX);

/** Eigene Links: sichere Webadresse (https) oder eine Seite dieser Webseite; nie die Redaktion. */
export function validNavHref(href: string): boolean {
  if (href.length > NAV_HREF_MAX || /\s/.test(href)) return false;
  if (href.startsWith('https://')) return href.length > 'https://'.length + 2;
  return href.startsWith('/') && !href.startsWith('//') && !href.startsWith('/admin');
}

/** `label` leer = Standardname der Seite; `href` nur bei eigenen Links gesetzt. */
export const navEntrySchema = z.object({ key: z.string().min(1).max(40), label: z.string().max(NAV_LABEL_MAX), hidden: z.boolean(), href: z.string().max(NAV_HREF_MAX) })
  .refine(entry => entry.href === '' || validNavHref(entry.href));
const navList = z.array(navEntrySchema).max(60);
export const navSchema = z.object({ karten: navList, region: navList, mehr: navList });
export type NavEntry = z.infer<typeof navEntrySchema>;
export type SiteNav = Record<NavGroupId, NavEntry[]>;

/** Standard-Navigation; `hidden` nimmt die früher getrennt gespeicherten ausgeblendeten Rubriken auf. */
export function defaultNav(hidden: readonly string[] = []): SiteNav {
  const nav: SiteNav = { karten: [], region: [], mehr: [] };
  for (const group of SITE_NAV) for (const item of group.items) nav[group.id].push({ key: item.key, label: '', hidden: item.key !== NAV_LOCKED && hidden.includes(item.key), href: '' });
  return nav;
}

/**
 * Gespeicherte Navigation lesen. Jede Seite steht danach genau einmal in einem Menü (Fehlendes
 * kehrt sichtbar ins Standard-Menü zurück); eigene Links ohne Namen oder mit unsicherer Adresse entfallen.
 */
export function normalizeNav(input: unknown, legacyHidden?: unknown): SiteNav {
  const off = Array.isArray(legacyHidden) ? legacyHidden.filter((id): id is string => typeof id === 'string') : [];
  if (!input || typeof input !== 'object') return defaultNav(off);
  const stored = input as Partial<Record<NavGroupId, unknown>>;
  const nav: SiteNav = { karten: [], region: [], mehr: [] };
  const seen = new Set<string>();
  let custom = 0;
  for (const group of NAV_GROUPS) {
    const list = stored[group];
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const parsed = navEntrySchema.safeParse(raw);
      if (!parsed.success || seen.has(parsed.data.key)) continue;
      const { key, hidden } = parsed.data;
      const label = parsed.data.label.trim();
      if (PAGES.has(key)) nav[group].push({ key, label, hidden: key !== NAV_LOCKED && hidden, href: '' });
      else if (isCustomNav(key) && label && parsed.data.href && custom < NAV_CUSTOM_MAX) { nav[group].push({ key, label, hidden, href: parsed.data.href }); custom += 1; }
      else continue;
      seen.add(key);
    }
  }
  for (const group of SITE_NAV) for (const item of group.items) if (!seen.has(item.key)) nav[group.id].push({ key: item.key, label: '', hidden: false, href: '' });
  return nav;
}

export type NavLink = { key: string; name: string; to: NavPage['to'] | null; href: string };

/** Menüs so, wie Besucher sie sehen: Ausgeblendetes und leere Menüs entfallen. */
export function visibleNav(nav: SiteNav): { id: NavGroupId; name: string; items: NavLink[] }[] {
  return NAV_GROUPS.map(id => ({
    id, name: NAV_GROUP_NAMES[id],
    items: nav[id].flatMap((entry): NavLink[] => {
      if (entry.hidden) return [];
      const page = PAGES.get(entry.key);
      if (page) return [{ key: entry.key, name: entry.label || page.name, to: page.to, href: '' }];
      return entry.label && validNavHref(entry.href) ? [{ key: entry.key, name: entry.label, to: null, href: entry.href }] : [];
    }),
  })).filter(group => group.items.length > 0);
}

const groupOf = (nav: SiteNav, key: string) => NAV_GROUPS.find(group => nav[group].some(entry => entry.key === key));

/** Eintrag innerhalb seines Menüs um eine Stelle verschieben. */
export function moveNavEntry(nav: SiteNav, key: string, delta: -1 | 1): SiteNav {
  const group = groupOf(nav, key);
  if (!group) return nav;
  const list = [...nav[group]];
  const from = list.findIndex(entry => entry.key === key);
  const [item] = list.splice(from, 1);
  const to = from + delta;
  if (!item || to < 0 || to > list.length) return nav;
  list.splice(to, 0, item);
  return { ...nav, [group]: list };
}

/** Eintrag in ein anderes Menü legen; er steht dort zuunterst. */
export function assignNavEntry(nav: SiteNav, key: string, target: NavGroupId): SiteNav {
  const group = groupOf(nav, key);
  const entry = group && nav[group].find(item => item.key === key);
  if (!group || !entry || group === target) return nav;
  return { ...nav, [group]: nav[group].filter(item => item.key !== key), [target]: [...nav[target], entry] };
}

/** Namen, Adresse oder Sichtbarkeit ändern; das Impressum bleibt sichtbar. */
export function patchNavEntry(nav: SiteNav, key: string, patch: Partial<Pick<NavEntry, 'label' | 'hidden' | 'href'>>): SiteNav {
  const group = groupOf(nav, key);
  if (!group) return nav;
  return { ...nav, [group]: nav[group].map(entry => entry.key !== key ? entry : { ...entry, ...patch, hidden: key !== NAV_LOCKED && (patch.hidden ?? entry.hidden), href: isCustomNav(key) ? patch.href ?? entry.href : '' }) };
}

export const customNavCount = (nav: SiteNav) => NAV_GROUPS.reduce((sum, group) => sum + nav[group].filter(entry => isCustomNav(entry.key)).length, 0);

/** Leeren eigenen Link anlegen; `id` kommt vom Aufrufer, damit die Funktion rein bleibt. */
export function addNavLink(nav: SiteNav, group: NavGroupId, id: string): SiteNav {
  const key = `${CUSTOM_PREFIX}${id}`.slice(0, 40);
  if (customNavCount(nav) >= NAV_CUSTOM_MAX || groupOf(nav, key)) return nav;
  return { ...nav, [group]: [...nav[group], { key, label: '', hidden: false, href: '' }] };
}

/** Nur eigene Links lassen sich löschen; Seiten der Webseite werden ausgeblendet. */
export function removeNavLink(nav: SiteNav, key: string): SiteNav {
  const group = groupOf(nav, key);
  if (!group || !isCustomNav(key)) return nav;
  return { ...nav, [group]: nav[group].filter(entry => entry.key !== key) };
}
