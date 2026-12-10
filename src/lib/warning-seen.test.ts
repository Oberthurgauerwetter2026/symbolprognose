import { describe, expect, it } from 'vitest';
import { parseSeen, seenAfterVisit, unseenWarnings } from './warning-seen';

describe('gesehene Warnungen', () => {
  it('zählt jede aktive Warnung, solange die Warnkarte nicht geöffnet wurde', () => {
    expect(unseenWarnings(['a', 'b', 'c'], parseSeen(null))).toEqual(['a', 'b', 'c']);
  });
  it('entfernt die Markierung nach dem Öffnen der Warnkarte', () => {
    const seen = seenAfterVisit(['a', 'b']);
    expect(unseenWarnings(['a', 'b'], seen)).toEqual([]);
  });
  it('markiert eine später ausgegebene Warnung erneut', () => {
    const seen = seenAfterVisit(['a', 'b']);
    expect(unseenWarnings(['a', 'b', 'neu'], seen)).toEqual(['neu']);
  });
  it('vergisst abgelaufene Warnungen', () => {
    expect(seenAfterVisit(['b', 'a', 'b'])).toEqual(['a', 'b']);
    expect(seenAfterVisit([])).toEqual([]);
  });
  it('behandelt einen unlesbaren Speicher als «nichts gesehen»', () => {
    expect(parseSeen('{kaputt')).toEqual([]);
    expect(parseSeen('{"a":1}')).toEqual([]);
    expect(parseSeen('["a",3]')).toEqual(['a']);
  });
});
