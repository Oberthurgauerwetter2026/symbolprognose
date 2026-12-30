import { describe, expect, it } from "vitest";
import {
  ADVISORY_TEMPLATES,
  TEMPLATES,
  extractWindDirection,
  fillTemplate,
  type HazardId,
  type WarnLevel,
} from "./warnings-config";

describe("warnings-config description templates", () => {
  it("omits 'örtlich' across all hazard descriptions", () => {
    const hazards = Object.keys(TEMPLATES) as HazardId[];
    for (const h of hazards) {
      for (const l of [1, 2, 3] as WarnLevel[]) {
        expect(TEMPLATES[h][l].description.toLowerCase()).not.toContain("örtlich");
      }
    }
  });

  it("uses 'Starker/Starke' for level 2 and omits snow drifts", () => {
    expect(fillTemplate(TEMPLATES.regen[2].description)).toBe("Starker Regen.");
    expect(fillTemplate(TEMPLATES.schnee[2].description)).toBe("Starker Schneefall.");
    expect(fillTemplate(TEMPLATES.schnee[3].description)).toBe("Intensiver Schneefall.");
    expect(fillTemplate(TEMPLATES.gewitter[2].description)).toBe(
      "Starke Gewitter mit Starkregen, Hagel und starken Böen.",
    );
  });

  it("adds 'Erwartete …' only when a value is entered", () => {
    expect(fillTemplate(TEMPLATES.regen[1].description)).toBe("Mässiger Regen.");
    expect(fillTemplate(TEMPLATES.regen[1].description, "20–35", 12)).toBe(
      "Mässiger Regen. Erwartete Mengen 20–35 mm in 12 Stunden.",
    );
  });

  it("adds entered values to advisory descriptions too", () => {
    expect(fillTemplate(ADVISORY_TEMPLATES.wind[2].description)).toBe(
      "Deutlich erhöhte Böen möglich.",
    );
    expect(fillTemplate(ADVISORY_TEMPLATES.wind[2].description, "80 bis 110")).toBe(
      "Deutlich erhöhte Böen möglich. Erwartete Böenspitzen 80 bis 110 km/h.",
    );
    expect(fillTemplate(ADVISORY_TEMPLATES.regen[1].description, "20–35", 12)).toBe(
      "Erhöhte Regenneigung. Erwartete Mengen 20–35 mm in 12 Stunden.",
    );
    for (const hazard of ["gewitter", "schnee", "glaette", "frost"] as HazardId[]) {
      expect(fillTemplate(ADVISORY_TEMPLATES[hazard][1].description)).not.toContain("Erwartete");
      expect(fillTemplate(ADVISORY_TEMPLATES[hazard][1].description, "10", 12)).toContain("10");
    }
  });

  it("uses Hauptwindrichtung instead of generic text for wind", () => {
    expect(fillTemplate(TEMPLATES.wind[1].description)).toBe("");
    expect(fillTemplate(TEMPLATES.wind[2].description, "", 6, "West")).toBe(
      "Hauptwindrichtung: West.",
    );
    expect(fillTemplate(TEMPLATES.wind[2].description, "70–90", 6, "Nordost (Bise)")).toBe(
      "Hauptwindrichtung: Nordost (Bise). Erwartete Böenspitzen 70–90 km/h.",
    );
    expect(extractWindDirection("Hauptwindrichtung: Südwest. Erwartete Böenspitzen 80 km/h.")).toBe(
      "Südwest",
    );
  });
});