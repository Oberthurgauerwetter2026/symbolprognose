import { describe, expect, it } from "vitest";
import { legacyEmbedTarget } from "./embed-redirects";

describe("frühere Einbettungsadressen", () => {
  it("führen auf die passende Seite der Webseite", () => {
    expect(legacyEmbedTarget("radar")).toBe("/karten/radar");
    expect(legacyEmbedTarget("niederschlag")).toBe("/karten/niederschlag");
    expect(legacyEmbedTarget("wind")).toBe("/karten/wind");
    expect(legacyEmbedTarget("warnungen")).toBe("/karten/warnungen");
    expect(legacyEmbedTarget("satellit-loop")).toBe("/karten/satellit");
    expect(legacyEmbedTarget("stationen-extrem")).toBe("/karten/messwerte");
    expect(legacyEmbedTarget("lokalprognose/")).toBe("/karten/lokal");
  });
  it("führen bei unbekannten Adressen auf die Startseite", () => {
    expect(legacyEmbedTarget("gibt-es-nicht")).toBe("/");
    expect(legacyEmbedTarget(undefined)).toBe("/");
    expect(legacyEmbedTarget("toString")).toBe("/");
  });
});
