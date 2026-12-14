import { describe, expect, it } from 'vitest';
import { joinReportText, splitReportText } from './report-editor-text';
describe('separate editorial temperature and wind', () => {
  it('keeps separate temperature and wind paragraphs in the same published block', () => {
    const text = 'Stark bewölkt.\n\nHöchstwerte um 6 Grad.\n\nMässiger Südwestwind.';
    expect(splitReportText(text)).toEqual({ weather: 'Stark bewölkt.', temperature: 'Höchstwerte um 6 Grad.', wind: 'Mässiger Südwestwind.' });
    expect(joinReportText(splitReportText(text))).toBe(text);
  });
  it('retains ambiguous combined legacy paragraphs without guessing or losing text', () => {
    const text = 'Temperatur 5 Grad bei Südwestwind.';
    expect(splitReportText(text)).toEqual({ weather: text, temperature: '', wind: '' });
    expect(joinReportText(splitReportText(text))).toBe(text);
  });
  it('keeps rewritten weather out of the temperature field when both share a paragraph', () => {
    const text = 'Am Vormittag häufig stark bewölkt, am Nachmittag einzelne Schauer. Höchstwerte um 6 Grad.';
    expect(splitReportText(text)).toEqual({
      weather: 'Am Vormittag häufig stark bewölkt, am Nachmittag einzelne Schauer.',
      temperature: 'Höchstwerte um 6 Grad.',
      wind: '',
    });
  });
  it('separates rewritten weather, temperature and wind sentences inside one paragraph', () => {
    const text = 'Am Vormittag häufig stark bewölkt, am Nachmittag einzelne Schauer. Höchstwerte um 6 Grad. Mässiger Südwestwind.';
    expect(splitReportText(text)).toEqual({
      weather: 'Am Vormittag häufig stark bewölkt, am Nachmittag einzelne Schauer.',
      temperature: 'Höchstwerte um 6 Grad.',
      wind: 'Mässiger Südwestwind.',
    });
  });
  it('allows editing either field independently and omits empty fields', () => {
    expect(joinReportText({ weather: '', temperature: '  Tiefstwerte -1 Grad. ', wind: 'Schwache Bise.' })).toBe('Tiefstwerte -1 Grad.\n\nSchwache Bise.');
  });
});
