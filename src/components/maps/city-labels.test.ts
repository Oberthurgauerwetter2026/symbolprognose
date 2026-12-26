import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { buildCityLabels } from "./city-labels";
import { REFERENCE_CITIES } from "@/data/reference-cities";
import { SURROUNDING_MAP_PLACES } from "@/data/surrounding-map-places";

const namesAt = (z: number) => new Set(buildCityLabels(z).map((l) => l.name));

/** Umkreisorte, die nicht schon als Referenzstadt gesetzt sind. */
const surroundingOnly = SURROUNDING_MAP_PLACES.filter(
  (p) => !REFERENCE_CITIES.some((c) => c.name === p.name),
).map((p) => p.name);

describe("Umkreisorte auf den Karten", () => {
  it("erscheint nichts aus dem Umkreis, bevor man hineinzoomt", () => {
    const shown = namesAt(9);
    for (const name of surroundingOnly) {
      assert.ok(!shown.has(name), `${name} erscheint schon bei Zoom 9`);
    }
  });

  it("zeigt beim Hineinzoomen die Städte im weiteren Umkreis", () => {
    const shown = namesAt(11.5);
    for (const name of ["Weinfelden", "Rorschach", "Uzwil"]) {
      assert.ok(shown.has(name), `${name} fehlt bei Zoom 11.5`);
    }
  });

  it("lässt Konstanz bei keinem Zoom zu", () => {
    for (const z of [8, 9, 10.5, 11.5, 12, 13.5, 15]) {
      assert.ok(!namesAt(z).has("Konstanz"), `Konstanz erscheint bei Zoom ${z}`);
    }
  });

  it("verdrängt keine Orte des Oberthurgaus", () => {
    const shown = namesAt(12);
    for (const name of ["Amriswil", "Arbon", "Romanshorn"]) {
      assert.ok(shown.has(name), `${name} fehlt bei Zoom 12`);
    }
  });

  it("hat für jeden Umkreisort eine Zoomschwelle", () => {
    for (const p of SURROUNDING_MAP_PLACES) {
      assert.ok(
        typeof p.minZoom === "number" && p.minZoom >= 10.5,
        `${p.name} hat keine passende Zoomschwelle`,
      );
    }
  });
});
