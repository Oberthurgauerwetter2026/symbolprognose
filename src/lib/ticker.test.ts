import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { firstTickerProduct, visiblePosts, moveTickerProduct } from "./ticker";
import { widgetSplit, WIDGET_VISIBLE } from "./ticker";
import { articleLink, articleRef } from "./ticker";
describe("articleRef", () => {
  it("erkennt verknüpfte News und Wissenswertes auf den eigenen Adressen", () => {
    assert.deepEqual(articleRef(articleLink("news", "aufholjagd")), { kind: "news", slug: "aufholjagd" });
    assert.deepEqual(articleRef(articleLink("wissen", "bise")), { kind: "wissen", slug: "bise" });
    assert.deepEqual(articleRef("https://www.oberthurgauerwetter.ch/wissenswertes/foehn/"), { kind: "wissen", slug: "foehn" });
  });
  it("fremde Adressen, Übersichten und andere Seiten sind kein Beitrag", () => {
    assert.equal(articleRef("https://example.com/news/aufholjagd"), null);
    assert.equal(articleRef("https://oberthurgauerwetter.ch/news"), null);
    assert.equal(articleRef("https://oberthurgauerwetter.ch/karten/radar"), null);
    assert.equal(articleRef(""), null);
    assert.equal(articleRef(null), null);
  });
});
const now = Date.parse("2026-11-13T20:00:00Z");
describe("Anhang-Reihenfolge", () => {
  it("verschiebt Karten und übernimmt die erste als Vorschaubild", () => {
    const moved = moveTickerProduct(["radar", "wind-max", "bodendruck"], "wind-max", -1);
    assert.deepEqual(moved, ["wind-max", "radar", "bodendruck"]);
    assert.equal(firstTickerProduct(moved.join(","))?.id, "wind-max");
    assert.deepEqual(moveTickerProduct(moved, "wind-max", 1), ["radar", "wind-max", "bodendruck"]);
  });
  it("belässt Karten an den Grenzen und unbekannte Karten unverändert", () => {
    const ids = ["radar", "wind-max"];
    assert.deepEqual(moveTickerProduct(ids, "radar", -1), ids);
    assert.deepEqual(moveTickerProduct(ids, "wind-max", 1), ids);
    assert.deepEqual(moveTickerProduct(ids, "unbekannt", 1), ids);
  });
});
describe("firstTickerProduct", () => {
  it("wählt für das kleine Vorschaubild die erste Karte in der beigefügten Reihenfolge", () => {
    assert.equal(firstTickerProduct("wind-max,radar,bodendruck")?.id, "wind-max");
    assert.equal(firstTickerProduct("radar,wind-max,bodendruck")?.id, "radar");
  });
  it("überspringt unbekannte IDs und erhält alte Kartenkennungen", () => {
    assert.equal(firstTickerProduct("unknown,regensumme,wind")?.id, "rain-past-24");
    assert.equal(firstTickerProduct(null), null);
    assert.equal(firstTickerProduct(""), null);
  });
});
const at = (h: number) => ({ created_at: new Date(now - h * 3600_000).toISOString() });
describe("widgetSplit", () => {
  it("zeigt im Widget nur die neuesten drei Meldungen", () => {
    const r = widgetSplit([1, 2, 3, 4, 5]);
    assert.equal(WIDGET_VISIBLE, 3);
    assert.deepEqual(r.shown, [1, 2, 3]);
    assert.deepEqual(r.rest, [4, 5]);
  });
  it("ohne vierte Meldung gibt es kein «weitere …»", () => {
    assert.deepEqual(widgetSplit([1, 2, 3]).rest, []);
  });
});
describe("visiblePosts", () => {
  it("neueste Meldung zuerst", () => {
    const r = visiblePosts([at(5), at(1), at(3)], now);
    assert.deepEqual(r.map((p) => p.created_at), [at(1), at(3), at(5)].map((p) => p.created_at));
  });
  it("Ticker verschwindet, wenn neueste Meldung älter als 24 h", () => {
    assert.equal(visiblePosts([at(25), at(30)], now).length, 0);
  });
  it("bleibt sichtbar bei 23 h", () => {
    assert.equal(visiblePosts([at(23)], now).length, 1);
  });
});

import { productById as _pb, productPreview, TICKER_PRODUCTS as _all } from "./ticker";
describe("ticker catalog", () => {
  it("hat jede Summenkarte 12/24/48/72 h einzeln", () => {
    for (const h of [12, 24, 48, 72]) assert.equal(_pb(`snow-future-${h}`)?.path, `/karten/niederschlag?p=future&m=snow&h=${h}`);
    assert.equal(_all.filter((p) => p.path.includes("niederschlag")).length, 16);
  });
  it("hat Böenmaxima 12/24/48/72 h einzeln", () => {
    for (const h of [12, 24, 48, 72]) {
      const p = _pb(h === 24 ? "wind-max" : `wind-max-${h}`);
      assert.ok(p);
      assert.equal(p.path, `/karten/wind?max=${h}`);
      assert.equal(productPreview(p)?.src, `/vorschau/wind?clean=1&max=${h}`);
    }
  });
  it("alte Produkt-IDs bleiben gültig", () => assert.equal(_pb("regensumme")?.id, "rain-past-24"));
  it("keeps all 16 selected sum periods and phases in same-origin map-only previews", () => {
    for (const phase of ["rain", "snow"]) for (const period of ["past", "future"]) for (const h of [12, 24, 48, 72]) {
      const p = _pb(`${phase}-${period}-${h}`);
      assert.ok(p);
      assert.equal(productPreview(p)?.src, `/vorschau/niederschlag?p=${period}&m=${phase}&h=${h}&clean=1`);
    }
  });
  it("uses map-only previews for every local map", () => {
    for (const id of ["radar", "wind", "temperatur", "satellit", "warnungen"]) {
      const p = _pb(id);
      assert.ok(p);
      assert.equal(new URL(productPreview(p)?.src ?? "", "https://example.test").searchParams.get("clean"), "1");
    }
  });
});
