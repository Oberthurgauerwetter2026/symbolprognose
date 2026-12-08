import { describe, expect, it } from "vitest";
import { DEFAULT_MIN_LEVEL, HAZARD_IDS, normalizeHazards, prefsSummary, showSubscriptionEntry, subscriptionPrefs, wantsWarning } from "./push-prefs";

describe("Warn-Abo: Mindeststufe und Gefahren", () => {
  it("blendet den Gemeinde-Einstieg bei aktivem Geräte-Abo aus", () => {
    expect(showSubscriptionEntry('active')).toBe(false);
  });

  it("bietet ohne aktives Abo den Gemeinde-Einstieg an", () => {
    expect(showSubscriptionEntry('off')).toBe(true);
    expect(showSubscriptionEntry('broken')).toBe(true);
  });

  it("bewirbt während einer ungeklärten Abo-Prüfung keine Neuanmeldung", () => {
    expect(showSubscriptionEntry('loading')).toBe(false);
    expect(showSubscriptionEntry('unknown')).toBe(false);
  });

  it("wählt für neue Abos Stufe 2 vor", () => {
    expect(DEFAULT_MIN_LEVEL).toBe(2);
  });

  it("meldet die gewählte Stufe und alle höheren", () => {
    const sub = { min_level: 2, hazards: null };
    expect(wantsWarning(sub, { level: 1, hazard: "regen" })).toBe(false);
    expect(wantsWarning(sub, { level: 2, hazard: "regen" })).toBe(true);
    expect(wantsWarning(sub, { level: 3, hazard: "regen" })).toBe(true);
  });

  it("lässt bestehende Abos ohne Einstellungen alles erhalten", () => {
    expect(wantsWarning({}, { level: 1, hazard: "frost" })).toBe(true);
    expect(wantsWarning({ min_level: null, hazards: null }, { level: 1, hazard: "wind" })).toBe(true);
  });

  it("meldet nur gewählte Gefahren", () => {
    const sub = { min_level: 1, hazards: ["gewitter", "wind"] };
    expect(wantsWarning(sub, { level: 3, hazard: "schnee" })).toBe(false);
    expect(wantsWarning(sub, { level: 1, hazard: "gewitter" })).toBe(true);
  });

  it("speichert alle Gefahren als «alle»", () => {
    expect(normalizeHazards(HAZARD_IDS)).toBeNull();
    expect(normalizeHazards(["wind", "wind", "hitze"])).toEqual(["wind"]);
  });

  it("ändert nur mitgegebene Einstellungen und lehnt Ungültiges ab", () => {
    expect(subscriptionPrefs(undefined, undefined)).toEqual({});
    expect(subscriptionPrefs(3, ["frost"])).toEqual({ min_level: 3, hazards: ["frost"] });
    expect(() => subscriptionPrefs(5, undefined)).toThrow();
    expect(() => subscriptionPrefs(2, [])).toThrow();
    expect(() => subscriptionPrefs(2, ["hitze"])).toThrow();
  });

  it("fasst das Abo in einer Zeile zusammen", () => {
    expect(prefsSummary(["Amriswil"], 2, null)).toBe("Amriswil · Ab Stufe 2 · Alle Gefahren");
    expect(prefsSummary(["Amriswil", "Arbon", "Egnach"], 3, ["gewitter", "wind"])).toBe("Amriswil +2 · Ab Stufe 3 · Gewitter, Wind");
  });
});
