import { describe, expect, it } from 'vitest';
import { defaultLayout, layoutSchema, normalizeLayout, normalizeTabs, TILE_IDS, toggleTabTile } from './tile-layout';
import { parseHomeTab, tabTiles, TAB_TILES } from './home-tabs';

const ids = (tab: Parameters<typeof tabTiles>[1], tiles = defaultLayout().mobile) => tabTiles(tiles, tab).map(tile => tile.id);

describe('home tabs', () => {
  it('opens Home for a missing or unknown tab', () => {
    expect([parseHomeTab(undefined), parseHomeTab('xyz'), parseHomeTab('karten')]).toEqual(['home', 'home', 'karten']);
  });
  it('keeps Home to the most important tiles in full width', () => {
    const home = tabTiles(defaultLayout().mobile, 'home');
    expect(home.map(tile => tile.id).sort()).toEqual(['bericht', 'radar', 'ticker']);
    expect(home.every(tile => tile.width === 'full')).toBe(true);
  });
  it('lists every map under Karten, including the ones on Home', () => {
    expect(ids('karten').sort()).toEqual(['messwerte', 'radar', 'region', 'satellit', 'snowcast', 'stationen', 'summen', 'warnungen', 'wind']);
  });
  it('shows sections hidden in the arrangement in their tab, because the phone has no footer', () => {
    expect(ids('region')).toEqual(expect.arrayContaining(['news', 'foto', 'webcams', 'galerie']));
    expect(ids('mehr').sort()).toEqual(['gaestebuch', 'kontakt', 'unterstuetzen', 'wissenswertes']);
  });
  it('follows the published order and drops a tile hidden from Home', () => {
    const tiles = defaultLayout().mobile.map(tile => tile.id === 'ticker' ? { ...tile, visible: false } : tile).reverse();
    expect(ids('home', tiles)).toEqual(['bericht', 'radar']);
  });
  it('reaches every tile through some tab', () => {
    const reachable = new Set(Object.values(TAB_TILES).flat());
    expect(TILE_IDS.filter(id => !reachable.has(id))).toEqual([]);
  });
  it('shows a tile in the tab the editor assigned it to', () => {
    const tabs = toggleTabTile(defaultLayout().tabs, 'home', 'webcams');
    const home = tabTiles(defaultLayout().mobile, 'home', tabs).map(tile => tile.id);
    expect(home).toContain('webcams');
    expect(tabTiles(defaultLayout().mobile, 'region', tabs).map(tile => tile.id)).toContain('webcams');
    const moved = toggleTabTile(tabs, 'region', 'webcams');
    expect(tabTiles(defaultLayout().mobile, 'region', moved).map(tile => tile.id)).not.toContain('webcams');
  });
  it('never removes a tile from its last tab', () => {
    const tabs = defaultLayout().tabs;
    expect(toggleTabTile(tabs, 'mehr', 'kontakt')).toBe(tabs);
  });
  it('keeps an arrangement published before tabs existed on the standard tabs without partners on Home', () => {
    const { mobile, desktop } = defaultLayout();
    const layout = normalizeLayout({ version: 2, mobile, desktop });
    expect(layout.tabs).toEqual(defaultLayout().tabs);
    expect(layout.partnersOnHome).toBe(false);
    expect(layoutSchema.safeParse(layout).success).toBe(true);
  });
  it('returns a tile stored without any tab to its standard tab', () => {
    const tabs = normalizeTabs({ home: ['radar', 'unbekannt'], karten: [], region: [], mehr: [] });
    expect(tabs.home).toEqual(['radar']);
    expect(tabs.karten).toContain('wind');
    expect(tabs.mehr).toContain('kontakt');
    expect(TILE_IDS.filter(id => !Object.values(tabs).flat().includes(id))).toEqual([]);
  });
});
