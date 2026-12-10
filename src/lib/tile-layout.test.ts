import { describe, expect, it } from 'vitest';
import { defaultLayout, isNewTile, layoutSchema, moveTile, normalizeLayout, normalizeNewUntil, setNewTile, TILE_IDS, tileSpan } from './tile-layout';

describe('tile arrangement', () => {
  it('moves the chosen tile to the chosen position without losing tiles', () => {
    const tiles = defaultLayout().mobile;
    const moved = moveTile(tiles, 'galerie', 'radar');
    expect(moved[1]?.id).toBe('galerie');
    expect(new Set(moved.map(t => t.id)).size).toBe(TILE_IDS.length);
    expect(tiles[1]?.id).toBe('radar');
  });
  it('keeps phone and desktop arrangements independent', () => {
    const layout = defaultLayout();
    layout.mobile = moveTile(layout.mobile, 'ticker', 'radar');
    expect(layout.mobile[1]?.id).toBe('ticker');
    expect(layout.desktop[1]?.id).toBe('messwerte');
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
    expect(layout.mobile[1]).toEqual({ id: 'galerie', visible: true, width: 'full' });
    expect(layout.mobile).toHaveLength(TILE_IDS.length);
    expect(layout.mobile.slice(2).every(tile => !tile.visible)).toBe(true);
    expect(layoutSchema.safeParse(layout).success).toBe(true);
  });
  it('keeps the Christmas tile visible on top of an arrangement saved before it could be arranged', () => {
    const old = defaultLayout();
    const stored = { ...old, mobile: old.mobile.filter(tile => tile.id !== 'weihnachten'), desktop: old.desktop.filter(tile => tile.id !== 'weihnachten'), tabs: { ...old.tabs, home: ['radar'] } };
    const layout = normalizeLayout(stored);
    expect(layout.mobile[0]).toEqual({ id: 'weihnachten', visible: true, width: 'full' });
    expect(layout.desktop[0]).toEqual({ id: 'weihnachten', visible: true, width: 'half' });
    expect(layout.tabs.home).toContain('weihnachten');
  });
  it('lets the editor move the Christmas tile like any other tile', () => {
    const moved = moveTile(defaultLayout().mobile, 'weihnachten', 'ticker');
    expect(moved.findIndex(tile => tile.id === 'weihnachten')).toBe(defaultLayout().mobile.findIndex(tile => tile.id === 'ticker'));
    expect(normalizeLayout({ ...defaultLayout(), mobile: moved }).mobile).toEqual(moved);
  });
  it('marks a tile as new only until its date has passed', () => {
    const now = Date.parse('2026-12-11T08:00:00Z');
    const map = setNewTile({}, 'snowcast', 14, now);
    expect(map.snowcast).toBe('2026-12-25T08:00:00.000Z');
    expect(isNewTile(map, 'snowcast', now)).toBe(true);
    expect(isNewTile(map, 'snowcast', now + 14 * 86_400_000)).toBe(false);
    expect(isNewTile(map, 'radar', now)).toBe(false);
    expect(setNewTile(map, 'snowcast', 0, now)).toEqual({});
  });
  it('drops unusable new-marks and still accepts an arrangement saved without them', () => {
    expect(normalizeNewUntil({ radar: 'morgen', unbekannt: '2026-12-25T08:00:00Z', wind: '2026-12-25T08:00:00Z' })).toEqual({ wind: '2026-12-25T08:00:00.000Z' });
    const { newUntil: _unused, ...old } = defaultLayout();
    expect(normalizeLayout(old).newUntil).toEqual({});
    expect(layoutSchema.parse(old).newUntil).toEqual({});
  });
  it('uses two columns on phones and four on desktop', () => {
    expect([tileSpan('mobile', 'small'), tileSpan('mobile', 'full')]).toEqual([1, 2]);
    expect([tileSpan('desktop', 'small'), tileSpan('desktop', 'half'), tileSpan('desktop', 'full')]).toEqual([1, 2, 4]);
  });
});
