import { describe, expect, it } from "vitest";
import { subscribedWarningRegion, warningPushUrl } from "./warning-push-link";

describe("Warn-Push: Direktlink zur abonnierten Gemeinde", () => {
  it("wählt die erste abonnierte Gemeinde, die von der Warnung betroffen ist", () => {
    expect(subscribedWarningRegion(
      { region_ids: ["romanshorn", "amriswil", "arbon"] },
      ["arbon", "amriswil"],
    )).toBe("amriswil");
  });

  it("ignoriert nicht betroffene Abos und fehlende Gemeindeangaben", () => {
    expect(subscribedWarningRegion({ region_ids: ["romanshorn"] }, ["arbon"])).toBeNull();
    expect(subscribedWarningRegion({}, ["arbon"])).toBeNull();
  });

  it("trägt Warnung und Gemeinde in den Warnkarten-Link ein", () => {
    const url = new URL(warningPushUrl(
      "https://www.oberthurgauerwetter.ch/karten/warnungen",
      "warnung/123",
      "amriswil",
    ));
    expect(url.pathname).toBe("/karten/warnungen");
    expect(url.searchParams.get("warnung")).toBe("warnung/123");
    expect(url.searchParams.get("gemeinde")).toBe("amriswil");
  });

  it("lässt die Gemeinde weg, wenn keine abonnierte Zuordnung vorliegt", () => {
    const url = new URL(warningPushUrl(
      "https://www.oberthurgauerwetter.ch/karten/warnungen",
      "warnung-1",
      null,
    ));
    expect(url.searchParams.get("warnung")).toBe("warnung-1");
    expect(url.searchParams.has("gemeinde")).toBe(false);
  });
});
