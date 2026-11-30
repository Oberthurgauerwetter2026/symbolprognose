import { describe, expect, it } from 'vitest';
import { SITE_NAV } from './site-nav';
import { TILE_IDS } from './tile-layout';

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
});
