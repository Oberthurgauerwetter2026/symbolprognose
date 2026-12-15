import { describe, expect, it } from 'vitest';
import { joinReportText, splitReportText } from './report-editor-text';
import { copyFirstDayToForecast, copyFollowingDayText } from './weather-report';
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
  it('keeps the reported föhnbedingt weather sentence in weather', () => {
    const text = 'Föhnbedingt meist trocken, in der Folgenacht vereinzelt wenig Regen nicht ganz ausgeschlossen.';
    expect(splitReportText(text)).toEqual({ weather: text, temperature: '', wind: '' });
    expect(joinReportText(splitReportText(text))).toBe(text);
  });
  it('recognises actual Föhn and compound wind names', () => {
    expect(splitReportText('Mässiger Föhn. Kräftiger Südwestwind. Zeitweise Böen. Schwache Bise.')).toEqual({
      weather: '', temperature: '', wind: 'Mässiger Föhn. Kräftiger Südwestwind. Zeitweise Böen. Schwache Bise.',
    });
  });
  it('retains mixed weather statements rather than guessing a field', () => {
    const text = 'Der Südwestwind bringt Regen. Bei 5 Grad fällt Schnee.';
    expect(splitReportText(text)).toEqual({ weather: text, temperature: '', wind: '' });
  });
  it('does not read grad inside a word as temperature', () => {
    expect(splitReportText('Gerade bleibt es ruhig.')).toEqual({ weather: 'Gerade bleibt es ruhig.', temperature: '', wind: '' });
  });
  it('distributes both following-day copy paths and reloaded text without loss', () => {
    const text = 'Föhnbedingt meist trocken, in der Folgenacht vereinzelt wenig Regen nicht ganz ausgeschlossen. Höchstwerte um 6 Grad. Mässiger Föhn.';
    const days = [{ label: 'Mittwoch', text: 'Alter Text.' }, { label: 'Donnerstag', text }];
    const expected = { weather: 'Föhnbedingt meist trocken, in der Folgenacht vereinzelt wenig Regen nicht ganz ausgeschlossen.', temperature: 'Höchstwerte um 6 Grad.', wind: 'Mässiger Föhn.' };
    expect(splitReportText(copyFirstDayToForecast([days[1]!], 'Alter Text.'))).toEqual(expected);
    const copied = copyFollowingDayText(days, 0);
    expect(copied[0]?.label).toBe('Mittwoch');
    expect(splitReportText(copied[0]!.text)).toEqual(expected);
    expect(splitReportText(joinReportText(expected))).toEqual(expected);
  });
});
