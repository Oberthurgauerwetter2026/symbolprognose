import { describe, expect, it } from 'vitest';
import { storedWhiteChristmas, whiteChristmasSchema, whiteChristmasStand } from './white-christmas';

describe('Weisse Weihnachten', () => {
  it('zeigt ohne gültigen Inhalt keine Kachel', () => {
    expect(storedWhiteChristmas(null).active).toBe(false);
    expect(storedWhiteChristmas({ active: true, lake: 150, hills: 40, text: '' }).active).toBe(false);
  });
  it('nimmt nur ganze Prozentwerte von 0 bis 100 an', () => {
    expect(whiteChristmasSchema.safeParse({ active: true, lake: 15, hills: 40, text: '' }).success).toBe(true);
    expect(whiteChristmasSchema.safeParse({ active: true, lake: -1, hills: 40, text: '' }).success).toBe(false);
    expect(whiteChristmasSchema.safeParse({ active: true, lake: 15, hills: 40.5, text: '' }).success).toBe(false);
  });
  it('nennt den Stand in Schweizer Zeit', () => {
    expect(whiteChristmasStand('2026-12-07T23:30:00.000Z')).toBe('Stand 8. Dezember');
    expect(whiteChristmasStand('')).toBe('');
  });
});
