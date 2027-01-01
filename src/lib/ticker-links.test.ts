import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanLink, productById, productIds, productUrl, TICKER_PRODUCTS } from "./ticker";

function destination(id: string): string {
  const product = productById(id);
  assert.ok(product, `Produkt ${id} muss existieren`);
  return productUrl(product);
}

test("Radar und Satellit öffnen die eigenen Karten (die früheren WordPress-Seiten gibt es nicht mehr)", () => {
  assert.equal(destination("radar"), "https://oberthurgauer-wetter.lovable.app/karten/radar");
  assert.equal(destination("satellit"), "https://oberthurgauer-wetter.lovable.app/karten/satellit");
});
test("Wetterbericht bleibt auf der passenden WordPress-Seite", () => {
  assert.equal(destination("wetterbericht"), "https://www.oberthurgauerwetter.ch/wetterbericht/");
});
test("Warnungen öffnen die Warnkarte der App", () => {
  assert.equal(destination("warnungen"), "https://www.oberthurgauerwetter.ch/karten/warnungen");
});
test("alle Stationskarten öffnen die eigene Live-Messwertekarte in der gewählten Ansicht", () => {
  for (const [id, stat] of [["temp-current", "current"], ["gust-today", "gust"], ["rain-today", "rain"], ["temp-min", "min"], ["temp-max", "max"]]) {
    assert.equal(destination(id), `https://oberthurgauer-wetter.lovable.app/karten/messwerte?stat=${stat}`);
  }
  assert.equal(destination("hub-karte"), "https://oberthurgauer-wetter.lovable.app/karten/messwerte");
});
test("kein Ticker-Ziel und keine Vorschau führt mehr zum alten Hub oder zu gelöschten WordPress-Seiten", () => {
  for (const p of TICKER_PRODUCTS) for (const url of [productUrl(p), p.embed ?? "", p.path]) {
    assert.doesNotMatch(url, /live-wetterkarte|niederschlagsradar-3|satellitenbild-schweiz/);
  }
});
test("alle 16 Summenkarten behalten Niederschlagsart, Zeitraum und Stunden in der Grossansicht", () => {
  for (const phase of ["rain", "snow"]) for (const period of ["past", "future"]) for (const hours of [12, 24, 48, 72]) {
    assert.equal(destination(`${phase}-${period}-${hours}`), `https://oberthurgauer-wetter.lovable.app/karten/niederschlag?p=${period}&m=${phase}&h=${hours}`);
  }
});
test("Wind öffnet die interaktive Windkarte statt eines alten WordPress-Artikels", () => {
  assert.equal(destination("wind"), "https://oberthurgauer-wetter.lovable.app/karten/wind");
});
test("Maximalböen behalten den gewählten Zeitraum", () => {
  for (const h of [12, 24, 48, 72]) {
    const id = h === 24 ? "wind-max" : `wind-max-${h}`;
    assert.equal(destination(id), `https://oberthurgauer-wetter.lovable.app/karten/wind?max=${h}`);
  }
});
test("Bodendruck öffnet dieselbe Karte wie die Vorschau statt einer anderen Frontenanalyse", () => {
  assert.equal(destination("bodendruck"), "https://oberthurgauer-wetter.lovable.app/karten/bodendruck");
});
test("Regionskarte öffnet die Temperaturkarte statt des Modell-Erklärartikels", () => {
  assert.equal(destination("temperatur"), "https://oberthurgauer-wetter.lovable.app/karten/region");
});
test("Lokalprognose öffnet die bestehende interaktive Grossansicht", () => {
  assert.equal(destination("lokal"), "https://oberthurgauer-wetter.lovable.app/karten/lokal");
});
test("externe Produkte ohne passende WordPress-Seite behalten ihre Grossansicht", () => {
  assert.equal(destination("hub-dashboard"), "https://oberthurgauer-wetter.lovable.app/karten/stationen?tab=summen");
  assert.equal(destination("amr-prognose"), "https://oberthurgauerwetter2026.lovable.app/");
});
test("bereits veröffentlichte Meldungen mit alten Summen-IDs öffnen die korrekte Grossansicht", () => {
  assert.equal(destination("regensumme"), "https://oberthurgauer-wetter.lovable.app/karten/niederschlag?p=past&m=rain&h=24");
  assert.equal(destination("neuschnee"), "https://oberthurgauer-wetter.lovable.app/karten/niederschlag?p=past&m=snow&h=24");
  assert.equal(destination("regen-prognose"), "https://oberthurgauer-wetter.lovable.app/karten/niederschlag?p=future&m=rain&h=24");
  assert.equal(destination("schnee-prognose"), "https://oberthurgauer-wetter.lovable.app/karten/niederschlag?p=future&m=snow&h=24");
});
test("Link-Feld nimmt nur Web-Adressen", () => {
  assert.equal(cleanLink("foto.ch/x"), "https://foto.ch/x");
  assert.equal(cleanLink("javascript:alert(1)"), null);
  assert.equal(cleanLink(""), null);
});

test("mehrere Karten: unbekannte und doppelte IDs fallen weg", () => {
  assert.deepEqual(productIds("radar,radar,xyz,wind"), ["radar", "wind"]);
  assert.deepEqual(productIds(null), []);
});
