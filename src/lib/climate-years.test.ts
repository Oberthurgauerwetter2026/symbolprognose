import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { recentYearWindow, regionCoverageNote, showYearLabel, summarizeYearInSeries, yearLabelStride, yearPointSelectable, type ClimateYearPoint } from './climate-years';

const pt = (year: number, tempDev: number | null, rainRatio: number | null, extra: Partial<ClimateYearPoint> = {}): ClimateYearPoint => ({
  year, running: false, through: `${year}-12-31`, tempDev, meanTemp: null, tempNorm: null, rainRatio, rainSum: null, rainNorm: null,
  stations: 9, tempStations: tempDev === null ? 2 : 9, rainStations: rainRatio === null ? 2 : 9, ...extra,
});

describe('Klimamonitor Mehrjahresvergleich', () => {
  it('bestimmt wärmstes, kühles und mittleres Jahr innerhalb der Reihe', () => {
    const points = [pt(2013, -0.3, 1.05), pt(2014, 1.2, 0.96), pt(2022, 1.9, 0.82), pt(2026, 1.4, 0.92, { running: true, through: '2026-12-28' })];
    assert.equal(summarizeYearInSeries(points, 2022, 'Region')?.tempLine, 'Wärmstes Jahr seit 2013 (Region: +1,9 °C)');
    assert.equal(summarizeYearInSeries(points, 2026, 'Region')?.tempLine, '2.-wärmstes Jahr seit 2013 (Region: +1,4 °C)');
    assert.equal(summarizeYearInSeries(points, 2013, 'Region')?.tempLine, 'Kühlstes Jahr seit 2013 (Region: −0,3 °C)');
    assert.equal(summarizeYearInSeries(points, 2026, 'Region')?.running, true);
  });

  it('benennt nassestes und trockenstes Jahr sowie übliche Einordnung beim Niederschlag', () => {
    const points = [pt(2014, 1.0, 1.28), pt(2018, 1.5, 0.78), pt(2025, 1.1, 0.96)];
    assert.equal(summarizeYearInSeries(points, 2014, 'Güttingen')?.rainLine, 'Nassestes Jahr seit 2014 (128 % vom Soll)');
    assert.equal(summarizeYearInSeries(points, 2018, 'Güttingen')?.rainLine, 'Trockenstes Jahr seit 2014 (78 % vom Soll)');
    assert.equal(summarizeYearInSeries(points, 2025, 'Güttingen')?.rainLine, 'Niederschlag im üblichen Bereich (96 % vom Soll)');
  });

  it('lässt Jahre ohne auswertbare Werte unauswählbar und ohne Einordnung', () => {
    const empty = pt(2013, null, null, { stations: 2 });
    assert.equal(yearPointSelectable(empty), false);
    assert.equal(summarizeYearInSeries([empty, pt(2014, 1.1, 1.0)], 2013, 'Region'), null);
  });

  it('erzeugt einen kompakten Stations-Hinweis bei wachsendem Messnetz', () => {
    const note = regionCoverageNote([
      pt(2013, null, null, { stations: 2 }),
      pt(2014, 1.2, 1.0, { stations: 3 }),
      pt(2019, 1.0, 0.95, { stations: 5 }),
      pt(2021, 0.4, 1.1, { stations: 9 }),
    ]);
    assert.equal(note, 'Hinweis: 2013 unter 3 vollständigen Stationen (keine Regionswertung); 2014–2019 mit 3–5 Stationen, ab 2021 mit 9 Stationen.');
  });

  it('dünnt die Jahreszahlen bei langen Reihen und lässt sie bei kurzen vollständig', () => {
    assert.equal(yearLabelStride(13), 1);
    assert.equal(yearLabelStride(20), 1);
    assert.equal(yearLabelStride(30), 5);
    assert.equal(yearLabelStride(50), 10);
  });

  it('zeigt bei langen Reihen standardmässig nur die letzten zwanzig Jahre', () => {
    const long = Array.from({ length: 50 }, (_, i) => pt(1977 + i, 0.5, 1.0));
    assert.equal(recentYearWindow(long, 'recent').length, 20);
    assert.equal(recentYearWindow(long, 'recent')[0]?.year, 2007);
    assert.equal(recentYearWindow(long, 'all').length, 50);
    const short = Array.from({ length: 13 }, (_, i) => pt(2014 + i, 0.5, 1.0));
    assert.equal(recentYearWindow(short, 'recent').length, 13);
  });

  it('beschriftet bei langen Reihen nur die vollen Schritte und nie das letzte Jahr', () => {
    assert.equal(showYearLabel(1990, 10, 2026), true);
    assert.equal(showYearLabel(1987, 10, 2026), false);
    assert.equal(showYearLabel(2020, 10, 2026), true);
    assert.equal(showYearLabel(2026, 10, 2026), false);
    assert.equal(showYearLabel(2026, 1, 2026), true);
    assert.equal(showYearLabel(2013, 1, null), true);
  });

  it('ordnet ein Jahr über die ganze Reihe ein, auch wenn nur die letzten Jahre sichtbar sind', () => {
    const long = Array.from({ length: 50 }, (_, i) => pt(1977 + i, i === 49 ? 2.4 : 0.4, 1.0));
    const visible = recentYearWindow(long, 'recent');
    assert.equal(summarizeYearInSeries(visible, 2026, 'Güttingen')?.tempLine, 'Wärmstes Jahr seit 2007 (Güttingen: +2,4 °C)');
    assert.equal(summarizeYearInSeries(long, 2026, 'Güttingen')?.tempLine, 'Wärmstes Jahr seit 1977 (Güttingen: +2,4 °C)');
  });
});