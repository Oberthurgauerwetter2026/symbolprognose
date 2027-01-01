import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gustWindow, measuredGust, parseGustPastHours } from './station-gust-window';
import { productById, productUrl } from './ticker';

const station = { id: 'a', name: 'Amriswil', lat: 47.55, lon: 9.32 };
for (const hours of [12, 24, 48, 72] as const) {
  test(`gemessene vergangene ${hours} Stunden: gleiches Fenster in Vorschau und Karte`, () => {
    const now = Date.parse('2027-01-01T22:40:00Z');
    const window = gustWindow(now, hours);
    assert.equal(now - Date.parse(window.from), hours * 3_600_000);
    assert.equal(Date.parse(window.to), now);
    const product = productById(`gust-past-${hours}`);
    assert.ok(product);
    assert.equal(product.embed, `/vorschau/stationen-extrem?stat=gust&h=${hours}&clean=1`);
    assert.equal(productUrl(product), `https://oberthurgauer-wetter.lovable.app/karten/messwerte?stat=gust&h=${hours}`);
  });
}
test('gemessene Böe wird in km/h umgerechnet, fehlende Messung bleibt leer', () => {
  assert.equal(measuredGust(station, { wind_gust: 10, measured_at: '2027-01-01T22:30:00Z' }).gust, 36);
  assert.equal(measuredGust(station, { wind_gust: 0, measured_at: '2027-01-01T22:30:00Z' }).gust, 0);
  assert.equal(measuredGust(station, undefined).gust, null);
  assert.equal(measuredGust(station, { wind_gust: -1, measured_at: '' }).gust, null);
});
test('ungültiger Zeitraum wird nicht als Messfenster akzeptiert', () => {
  assert.equal(parseGustPastHours('48'), 48);
  assert.equal(parseGustPastHours(47), undefined);
  assert.equal(parseGustPastHours(0), undefined);
});