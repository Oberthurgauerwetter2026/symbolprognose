import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { initialSumMetric, stationFromLink, stationLinkName, stationLinkValue } from './station-view';

describe('Summen-Startansicht', () => {
  it('startet ohne Auswahl mit Temperatur', () => {
    assert.equal(initialSumMetric(), 'temperature');
  });
  it('erhält eine ausdrücklich gewählte Messgrösse', () => {
    assert.equal(initialSumMetric('rain'), 'rain');
    assert.equal(initialSumMetric('wind'), 'wind');
  });
});

describe('Lesbare Stationslinks', () => {
  const stations = [
    { id: '69a6f29c-6603-43fe-90a7-c92796183531', name: 'Amriswil' },
    { id: '2f0d7491-788a-494c-a03c-0b4fc96460e5', name: 'Roggwil' },
    { id: '11111111-1111-4111-8111-111111111111', name: 'Güttingen' },
  ];
  it('teilt Ortsnamen statt Zahlenkennungen', () => {
    assert.equal(stationLinkValue(stations, stations[0]!.id), 'amriswil');
    assert.equal(stationLinkValue(stations, stations[1]!.id), 'roggwil');
    assert.equal(stationLinkName('Güttingen'), 'guettingen');
    assert.equal(stationLinkName('Sitterdorf-Bischofszell'), 'sitterdorf-bischofszell');
  });
  it('öffnet die zugehörige Station über den Ortsnamen', () => {
    assert.equal(stationFromLink(stations, 'roggwil'), stations[1]!.id);
    assert.equal(stationFromLink(stations, 'guettingen'), stations[2]!.id);
  });
  it('erhält alte gespeicherte Links und ignoriert unbekannte Orte', () => {
    assert.equal(stationFromLink(stations, stations[1]!.id), stations[1]!.id);
    assert.equal(stationFromLink(stations, 'unbekannt'), undefined);
    assert.equal(stationFromLink(stations), undefined);
  });
});