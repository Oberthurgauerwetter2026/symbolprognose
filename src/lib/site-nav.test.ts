import { describe, expect, it } from 'vitest';
import { SITE_NAV, visibleSiteNav } from './site-nav';
import { defaultLayout, TILE_IDS } from './tile-layout';

const items = SITE_NAV.flatMap(group => group.items.map(item => ({ ...item })));

describe('Navigation der Kopfzeile', () => {
  it('führt zu jeder Rubrik genau einmal', () => {
    const ids = items.flatMap(item => item.id === null ? [] : [item.id]);
    expect([...ids].sort()).toEqual([...TILE_IDS].sort());
  });
  it('enthält das Impressum, weil die Fusszeile keine Links mehr trägt', () => {
    expect(items.map(item => item.to)).toContain('/impressum');
  });
  it('nennt keine Adresse doppelt und keine Redaktion', () => {
    const paths = items.map(item => item.to);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.some(path => path.startsWith('/admin'))).toBe(false);
  });
  it.each(TILE_IDS)('blendet %s nur aus, wenn der Navigations-Schalter aus ist', id => {
    const shown = visibleSiteNav([id]).flatMap(group => group.items);
    expect(shown.some(item => item.id === id)).toBe(false);
    expect(shown.filter(item => item.id !== null)).toHaveLength(TILE_IDS.length - 1);
  });
  it('zeigt Rubriken ohne Desktop-Kachel weiterhin im Menü', () => {
    const layout = defaultLayout();
    expect(layout.desktop.find(tile => tile.id === 'bericht')?.visible).toBe(false);
    const shown = visibleSiteNav(layout.navHidden).flatMap(group => group.items.map(item => item.id));
    expect(shown).toContain('bericht');
    expect(shown).toContain('wissenswertes');
  });
  it('behält Lokalprognose und Impressum ohne eigene Kachel und entfernt leere Gruppen', () => {
    const groups = visibleSiteNav(TILE_IDS);
    expect(groups.map(group => group.name)).toEqual(['Karten', 'Mehr']);
    expect(groups.flatMap(group => group.items.map(item => item.to))).toEqual(['/karten/lokal', '/impressum']);
  });
});
