import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { weatherMapSharePath } from './weather-map-share';

describe('Teilen der öffentlichen Karten', () => {
  it('deckt sämtliche öffentlichen Kartenprodukte ab', () => {
    const paths = [
      '/karten/region', '/karten/lokal', '/karten/wind', '/karten/radar',
      '/karten/niederschlag', '/karten/satellit', '/karten/warnungen',
      '/karten/messwerte', '/karten/stationen', '/karten/bodendruck',
      '/schneefallgrenze', '/klimamonitor',
    ];
    for (const path of paths) assert.equal(weatherMapSharePath(path), path);
  });

  it('übernimmt die aktuell gewählte Kartenansicht in den Link', () => {
    assert.equal(weatherMapSharePath('/karten/niederschlag/', '?m=schneehoehe&h=24'), '/karten/niederschlag?m=schneehoehe&h=24');
    assert.equal(weatherMapSharePath('/karten/stationen', '?tab=summen&st=amriswil'), '/karten/stationen?tab=summen&st=amriswil');
  });

  it('lässt Startseite, Berichte, Einbettungen und interne Vorschauen unverändert', () => {
    for (const path of ['/', '/wetterbericht', '/embed/radar', '/embed/region', '/vorschau/radar', '/admin']) {
      assert.equal(weatherMapSharePath(path), null);
    }
  });
});
