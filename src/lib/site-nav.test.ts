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
  it.each(TILE_IDS)('blendet die ausgeblendete Desktop-Kachel %s auch im Menü aus', id => {
    const tiles = defaultLayout().desktop.map(tile => ({ ...tile, visible: tile.id !== id }));
    const shown = visibleSiteNav(tiles).flatMap(group => group.items);
    expect(shown.some(item => item.id === id)).toBe(false);
    expect(shown.filter(item => item.id !== null)).toHaveLength(TILE_IDS.length - 1);
  });
  it('zeigt eine wieder eingeblendete Kachel erneut, unabhängig von der Reihenfolge', () => {
    const tiles = defaultLayout().desktop.map(tile => ({ ...tile, visible: tile.id === 'wind' })).reverse();
    const shown = visibleSiteNav(tiles).flatMap(group => group.items);
    expect(shown.filter(item => item.id !== null).map(item => item.id)).toEqual(['wind']);
  });
  it('behält Lokalprognose und Impressum ohne eigene Kachel und entfernt leere Gruppen', () => {
    const hidden = defaultLayout().desktop.map(tile => ({ ...tile, visible: false }));
    const groups = visibleSiteNav(hidden);
    expect(groups.map(group => group.name)).toEqual(['Karten', 'Mehr']);
    expect(groups.flatMap(group => group.items.map(item => item.to))).toEqual(['/karten/lokal', '/impressum']);
  });
});
