import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { adjacentChronicleMonth, chronicleAnnualView, chronicleMonthSelectable, climateYearsAvailable, regionalClimateYear, regionalClimateYears, returnChronicleMonth, selectChronicleMonth, type ChronicleMonth } from './climate-chronicle';

const month = (n: number, finished = true, tempDev: number | null = 1): ChronicleMonth => ({ month: n, finished, region: { tempDev, rainRatio: null } });

describe('Klimamonitor Monatschronik', () => {
  it('zeigt ein neues Jahr erst, wenn sein Januar abgeschlossen ist', () => {
    assert.deepEqual(climateYearsAvailable([2025, 2026, 2027], '2027-01-01'), [2025, 2026]);
    assert.deepEqual(climateYearsAvailable([2025, 2026, 2027], '2027-01-30'), [2025, 2026]);
    assert.deepEqual(climateYearsAvailable([2025, 2026, 2027], '2027-01-31'), [2025, 2026, 2027]);
    assert.deepEqual(climateYearsAvailable([2026, 2027], '2027-06-15'), [2026, 2027]);
  });
  it('beschränkt die obere Karten-Jahreswahl auf das Messnetz ab 2013', () => {
    assert.deepEqual(regionalClimateYears([1977, 2011, 2012, 2013, 2026]), [2013, 2026]);
    assert.deepEqual(regionalClimateYears([]), []);
  });
  it('öffnet auch aus einem historischen Direktlink keine Regionskarte vor 2013', () => {
    assert.equal(regionalClimateYear(1977), 2013);
    assert.equal(regionalClimateYear(2012), 2013);
    assert.equal(regionalClimateYear(2013), 2013);
    assert.equal(regionalClimateYear(2026), 2026);
  });
  it('kehrt vom Jahr zum zuletzt gewählten Monat zurück, auch Januar', () => {
    assert.equal(returnChronicleMonth([month(0), month(5), month(10)], 5), 5);
    assert.equal(returnChronicleMonth([month(0), month(10)], 0), 0);
  });
  it('nimmt ohne gültige vorherige Auswahl den neuesten verfügbaren Monat', () => {
    assert.equal(returnChronicleMonth([month(0), month(10), month(11, false)], null), 10);
    assert.equal(returnChronicleMonth([month(0), month(10)], 5), 10);
    assert.equal(returnChronicleMonth([], null), null);
  });
  it('blättert nur durch abgeschlossene auswertbare Monate, inklusive Januar', () => {
    const months = [month(0), month(1, true, null), month(2), month(3, false)];
    assert.equal(adjacentChronicleMonth(months, 2, -1), 0);
    assert.equal(adjacentChronicleMonth(months, 0, 1), 2);
    assert.equal(adjacentChronicleMonth(months, 0, -1), null);
    assert.equal(adjacentChronicleMonth(months, 2, 1), null);
  });
  it('öffnet von der Jahresbilanz den ersten oder letzten verfügbaren Monat', () => {
    assert.equal(adjacentChronicleMonth([month(0), month(10)], null, 1), 0);
    assert.equal(adjacentChronicleMonth([month(0), month(10)], null, -1), 10);
    assert.equal(adjacentChronicleMonth([], null, 1), null);
  });
  it('öffnet im laufenden Jahr standardmässig den neuesten abgeschlossenen auswertbaren Monat', () => {
    const months = [month(0), month(1), month(2, false), month(3, false)];
    assert.equal(selectChronicleMonth(true, months), 1);
  });
  it('öffnet abgeschlossene Jahre standardmässig als Jahreskarte', () => {
    assert.equal(selectChronicleMonth(false, [month(0), month(1), month(11)]), null);
  });
  it('öffnet einen Monat im abgeschlossenen Jahr nur auf ausdrückliche Auswahl', () => {
    assert.equal(selectChronicleMonth(false, [month(0), month(10), month(11)], 10), 10);
    assert.equal(selectChronicleMonth(false, [month(0), month(11)], 0), 0);
    assert.equal(selectChronicleMonth(false, [month(0), month(11)], 5), null);
  });
  it('öffnet die Jahreskarten bei ausdrücklicher Jahreswahl in laufenden und abgeschlossenen Jahren', () => {
    assert.equal(selectChronicleMonth(true, [month(0), month(1)], 'jahr'), null);
    assert.equal(selectChronicleMonth(false, [month(0), month(11)], 'jahr'), null);
  });
  it('lässt eine gültige Monatswahl zu, aber keinen laufenden oder leeren Monat', () => {
    const months = [month(0), month(1), month(2, false), month(3, true, null)];
    assert.equal(selectChronicleMonth(true, months, 0), 0);
    assert.equal(selectChronicleMonth(true, months, 2), 1);
    assert.equal(chronicleMonthSelectable(months[3]), false);
  });
  it('zeigt ohne abgeschlossenen Monat keine Monatskarte', () => {
    assert.equal(selectChronicleMonth(true, [month(0, false, null)]), null);
  });
  it('wechselt im Januar eines neuen Jahres automatisch auf die laufende Jahresansicht', () => {
    const januaryOnly = [month(0, false, null), month(1, false, null)];
    assert.equal(chronicleAnnualView(true, januaryOnly), true);
    assert.equal(chronicleAnnualView(true, [month(0), month(1, false)]), false);
    assert.equal(chronicleAnnualView(true, [month(0), month(1, false)], 'jahr'), true);
    assert.equal(chronicleAnnualView(false, [month(0), month(11)]), true);
    assert.equal(chronicleAnnualView(false, [month(0), month(11)], 0), false);
  });
});
