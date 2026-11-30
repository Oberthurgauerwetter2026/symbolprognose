import { describe, expect, it } from 'vitest';
import { defaultLayout, TILE_IDS } from './tile-layout';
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
});
