import { describe, expect, it } from 'vitest';
import { defaultLayout, footerTiles, layoutSchema, moveTile, normalizeLayout, TILE_IDS, tileSpan } from './tile-layout';

describe('tile arrangement', () => {
  it('moves the chosen tile to the chosen position without losing tiles', () => {
    const tiles = defaultLayout().mobile;
    const moved = moveTile(tiles, 'galerie', 'radar');
    expect(moved[0]?.id).toBe('galerie');
    expect(new Set(moved.map(t => t.id)).size).toBe(TILE_IDS.length);
    expect(tiles[0]?.id).toBe('radar');
  });
  it('keeps phone and desktop arrangements independent', () => {
    const layout = defaultLayout();
    layout.mobile = moveTile(layout.mobile, 'ticker', 'radar');
    expect(layout.mobile[0]?.id).toBe('ticker');
    expect(layout.desktop[0]?.id).toBe('messwerte');
  });
  it('rejects a saved arrangement with duplicate tiles', () => {
    const layout = defaultLayout();
    const first = layout.mobile[0];
    if (!first) throw new Error('Missing first tile');
    layout.mobile[1] = first;
    expect(layoutSchema.safeParse(layout).success).toBe(false);
  });
  it('falls back to the standard arrangement when nothing usable is stored', () => {
    expect(normalizeLayout(null)).toEqual(defaultLayout());
    expect(normalizeLayout({ mobile: 'x', desktop: [] })).toEqual(defaultLayout());
  });
  it('keeps a stored order and appends tiles added later as hidden', () => {
    const layout = normalizeLayout({ mobile: [{ id: 'galerie', visible: true, width: 'full' }, { id: 'unbekannt', visible: true, width: 'small' }], desktop: defaultLayout().desktop });
    expect(layout.mobile[0]).toEqual({ id: 'galerie', visible: true, width: 'full' });
    expect(layout.mobile).toHaveLength(TILE_IDS.length);
    expect(layout.mobile.slice(1).every(tile => !tile.visible)).toBe(true);
    expect(layoutSchema.safeParse(layout).success).toBe(true);
  });
  it('uses two columns on phones and four on desktop', () => {
    expect([tileSpan('mobile', 'small'), tileSpan('mobile', 'full')]).toEqual([1, 2]);
    expect([tileSpan('desktop', 'small'), tileSpan('desktop', 'half'), tileSpan('desktop', 'full')]).toEqual([1, 2, 4]);
  });
  it('keeps a section in the footer only while it is not shown as a tile', () => {
    const tiles = defaultLayout().mobile;
    expect(footerTiles(tiles)).toEqual(['news', 'wissenswertes', 'gaestebuch', 'unterstuetzen', 'foto', 'kontakt']);
    expect(footerTiles(tiles.map(tile => tile.id === 'kontakt' ? { ...tile, visible: true } : tile))).not.toContain('kontakt');
  });
});
