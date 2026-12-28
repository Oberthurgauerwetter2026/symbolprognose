import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { regionCoverageNote, summarizeYearInSeries, yearPointSelectable, type ClimateYearPoint } from './climate-years';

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
});