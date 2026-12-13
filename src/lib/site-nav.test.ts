import { describe, expect, it } from 'vitest';
import { addNavLink, assignNavEntry, defaultNav, moveNavEntry, NAV_CUSTOM_MAX, navSchema, normalizeNav, patchNavEntry, removeNavLink, SITE_NAV, validNavHref, visibleNav } from './site-nav';
import { defaultLayout, layoutSchema, normalizeLayout, PAGELESS_TILES, TILE_IDS } from './tile-layout';

const pages = SITE_NAV.flatMap(group => group.items.map(item => ({ ...item })));
const names = (nav = defaultNav()) => visibleNav(nav).map(group => [group.name, ...group.items.map(item => item.name)]);
const keys = (nav = defaultNav()) => visibleNav(nav).flatMap(group => group.items.map(item => item.key));

describe('Navigation der Kopfzeile', () => {
  it('verlinkt die Schneefallgrenze unter ihrer neuen Adresse', () => {
    expect(visibleNav(defaultNav()).flatMap(group => group.items).find(item => item.key === 'snowcast')?.to).toBe('/schneefallgrenze');
  });
  it('führt zu jeder Rubrik genau einmal', () => {
    const ids = pages.flatMap(item => item.id === null ? [] : [item.id]);
    expect([...ids].sort()).toEqual(TILE_IDS.filter(id => !PAGELESS_TILES.includes(id)).sort());
    expect(keys()).toHaveLength(pages.length);
  });
  it('nennt keine Adresse doppelt und keine Redaktion', () => {
    const paths = pages.map(item => item.to);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.some(path => path.startsWith('/admin'))).toBe(false);
  });
  it('zeigt Rubriken ohne Desktop-Kachel weiterhin im Menü', () => {
    const layout = defaultLayout();
    expect(layout.desktop.find(tile => tile.id === 'bericht')?.visible).toBe(false);
    expect(keys(layout.nav)).toEqual(expect.arrayContaining(['bericht', 'wissenswertes']));
  });
  it('übernimmt früher ausgeblendete Rubriken aus einer älteren Anordnung', () => {
    const old = { ...defaultLayout(), nav: undefined, navHidden: ['snowcast', 'news'] };
    const shown = keys(normalizeLayout(old).nav);
    expect(shown).not.toContain('snowcast');
    expect(shown).not.toContain('news');
    expect(shown).toContain('radar');
  });
  it('blendet einen Eintrag aus, lässt das Impressum aber immer stehen und leere Menüs weg', () => {
    let nav = defaultNav();
    for (const page of pages) nav = patchNavEntry(nav, page.key, { hidden: true });
    expect(names(nav)).toEqual([['Mehr', 'Impressum']]);
    expect(keys(normalizeNav({ mehr: [{ key: 'impressum', label: '', hidden: true, href: '' }] }))).toContain('impressum');
  });
  it('verschiebt Einträge innerhalb des Menüs und bleibt an den Rändern stehen', () => {
    const nav = moveNavEntry(defaultNav(), 'lokal', -1);
    expect(names(nav)[0]?.slice(0, 3)).toEqual(['Karten', 'Lokalprognose', 'Niederschlagsradar']);
    expect(moveNavEntry(nav, 'lokal', -1)).toBe(nav);
    expect(moveNavEntry(nav, 'snowcast', 1)).toBe(nav);
    expect(moveNavEntry(nav, 'lokal', 1)).toEqual(defaultNav());
  });
  it('legt eine Rubrik in ein anderes Menü, ohne sie zu verdoppeln', () => {
    const nav = assignNavEntry(defaultNav(), 'webcams', 'karten');
    expect(names(nav)[0]?.at(-1)).toBe('Webcams');
    expect(names(nav)[1]).not.toContain('Webcams');
    expect(keys(nav)).toHaveLength(pages.length);
    expect(assignNavEntry(nav, 'webcams', 'karten')).toBe(nav);
  });
  it('zeigt einen eigenen Namen und fällt bei leerem Namen auf den Standard zurück', () => {
    const nav = patchNavEntry(defaultNav(), 'radar', { label: 'Regenradar' });
    expect(names(nav)[0]?.[1]).toBe('Regenradar');
    expect(names(patchNavEntry(nav, 'radar', { label: '' }))[0]?.[1]).toBe('Niederschlagsradar');
    expect(names(normalizeNav({ karten: [{ key: 'radar', label: '   ', hidden: false, href: '' }] }))[0]?.[1]).toBe('Niederschlagsradar');
  });
  it('nimmt eigene Links mit https-Adresse oder Seitenpfad auf und löscht nur diese', () => {
    let nav = addNavLink(defaultNav(), 'mehr', 'a');
    expect(keys(nav)).not.toContain('x-a');
    nav = patchNavEntry(nav, 'x-a', { label: 'MeteoSchweiz', href: 'https://www.meteoschweiz.admin.ch' });
    expect(visibleNav(nav).at(-1)?.items.at(-1)).toEqual({ key: 'x-a', name: 'MeteoSchweiz', to: null, href: 'https://www.meteoschweiz.admin.ch' });
    expect(navSchema.safeParse(nav).success).toBe(true);
    expect(normalizeNav(nav)).toEqual(nav);
    expect(removeNavLink(nav, 'radar')).toBe(nav);
    expect(removeNavLink(nav, 'x-a')).toEqual(defaultNav());
    expect(patchNavEntry(nav, 'radar', { href: 'https://example.org' })).toEqual(nav);
  });
  it.each(['javascript:alert(1)', 'http://unsicher.ch', '//fremd.ch', '/admin', '/admin/bericht', 'https://', 'https://a b.ch', 'meteo.ch', ''])('lehnt die Adresse «%s» ab', href => {
    expect(validNavHref(href)).toBe(false);
    const nav = { ...defaultNav(), mehr: [...defaultNav().mehr, { key: 'x-b', label: 'Fremd', hidden: false, href }] };
    expect(keys(nav)).not.toContain('x-b');
    expect(keys(normalizeNav(nav))).not.toContain('x-b');
    if (href) expect(layoutSchema.safeParse({ ...defaultLayout(), nav }).success).toBe(false);
  });
  it.each(['https://www.srf.ch/meteo', '/karten/radar?zeit=jetzt', '/'])('lässt die Adresse «%s» zu', href => {
    expect(validNavHref(href)).toBe(true);
  });
  it(`begrenzt eigene Links auf ${NAV_CUSTOM_MAX}`, () => {
    let nav = defaultNav();
    for (let i = 0; i < NAV_CUSTOM_MAX + 3; i += 1) nav = addNavLink(nav, 'region', String(i));
    expect(nav.region.filter(entry => entry.key.startsWith('x-'))).toHaveLength(NAV_CUSTOM_MAX);
  });
  it('stellt fehlende oder doppelte Seiten beim Lesen wieder genau einmal her', () => {
    const nav = normalizeNav({ karten: [{ key: 'galerie', label: 'Bilder', hidden: false, href: '' }, { key: 'galerie', label: '', hidden: false, href: '' }], region: 'kaputt', mehr: [{ key: 'unbekannt', label: 'x', hidden: false, href: '' }] });
    expect(keys(nav)).toHaveLength(pages.length);
    expect(names(nav)[0]?.[1]).toBe('Bilder');
    expect(layoutSchema.safeParse({ ...defaultLayout(), nav }).success).toBe(true);
  });
});
