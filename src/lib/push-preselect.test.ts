import { describe, expect, it } from 'vitest';
import { preselectRegions } from './push-preselect';

const valid = ['amriswil', 'arbon', 'romanshorn'];

describe('Vorauswahl der Gemeinde beim Abonnieren', () => {
  it('wählt die angetippte Gemeinde für ein neues Abo vor', () => {
    expect(preselectRegions([], 'amriswil', valid)).toEqual({ regionIds: ['amriswil'], added: true });
  });
  it('ergänzt ein bestehendes Abo, ohne Gemeinden zu entfernen', () => {
    expect(preselectRegions(['arbon'], 'amriswil', valid)).toEqual({ regionIds: ['arbon', 'amriswil'], added: true });
  });
  it('ändert nichts, wenn die Gemeinde schon abonniert ist', () => {
    expect(preselectRegions(['arbon', 'amriswil'], 'amriswil', valid)).toEqual({ regionIds: ['arbon', 'amriswil'], added: false });
  });
  it('wählt ohne angetippte oder bei unbekannter Gemeinde nichts vor', () => {
    expect(preselectRegions([], null, valid)).toEqual({ regionIds: [], added: false });
    expect(preselectRegions(['arbon'], 'zürich', valid)).toEqual({ regionIds: ['arbon'], added: false });
  });
});
