import { describe, expect, it } from "vitest";
import {
  forecastCutoffMs, forecastInfoLine, parseForecastInfo, runLabel, untilLabel,
} from "./forecast-info";

const NOW = Date.parse("2026-12-09T04:30:00Z");

const manifest = {
  generatedAt: "2026-12-09T04:32:10Z",
  dataUpdatedAt: "2026-12-09T04:32:10Z",
  horizon: { end: "2026-12-14T00:00:00Z", hours: 115.5 },
  validation: { status: "ok" },
  models: {
    "icon-ch1": { run: "2026-12-09T00:00:00Z", runStatus: "confirmed", firstFrame: "2026-12-09T03:45:00Z", lastFrame: "2026-12-10T09:00:00Z" },
    "icon-ch2": { run: "2026-12-09T00:00:00Z", runStatus: "derived", firstFrame: "2026-12-10T10:00:00Z", lastFrame: "2026-12-14T00:00:00Z" },
    "icon-d2": { run: "2026-12-09T00:00:00Z", runStatus: "confirmed", used: true },
  },
};

describe("Herkunft der Prognose", () => {
  it("ältere Datensätze ohne Modellangaben liefern keine Auskunft und 48 Stunden", () => {
    const old = parseForecastInfo({ generatedAt: "2026-12-09T03:32:58Z", frames: [] });
    expect(old).toBeNull();
    expect(forecastCutoffMs(old, NOW)).toBe(NOW + 48 * 3_600_000);
  });

  it("die Prognose reicht bis zum letzten gültigen ICON-CH2-Zeitschritt", () => {
    const info = parseForecastInfo(manifest);
    expect(forecastCutoffMs(info, NOW)).toBe(Date.parse("2026-12-14T00:00:00Z"));
  });

  it("zeigt nie weiter als das Modell reicht", () => {
    const info = parseForecastInfo({ ...manifest, horizon: { end: "2027-01-01T00:00:00Z" } });
    expect(forecastCutoffMs(info, NOW)).toBe(NOW + 121 * 3_600_000);
  });

  it("unterscheidet bestätigte, abgeleitete und unbekannte Modellläufe", () => {
    expect(runLabel({ run: "2026-12-09T00:00:00Z", runStatus: "confirmed" })).toBe("Lauf 9.12. 00 UTC");
    expect(runLabel({ run: "2026-12-09T18:00:00Z", runStatus: "derived" })).toBe("Lauf 9.12. 18 UTC, abgeleitet");
    expect(runLabel({ run: null, runStatus: "unknown" })).toBe("Lauf unbekannt");
  });

  it("gibt eine Laufzeit ohne gültigen Status nie als gesichert aus", () => {
    const info = parseForecastInfo({
      ...manifest,
      models: { "icon-ch1": { run: "2026-12-09T00:00:00Z", runStatus: "sicher", lastFrame: "2026-12-10T09:00:00Z" } },
    });
    expect(info?.models[0]?.runStatus).toBe("unknown");
    expect(runLabel(info!.models[0]!)).toBe("Lauf unbekannt");
  });

  it("nennt ICON-D2 nur, wenn es tatsächlich verwendet wurde", () => {
    const info = parseForecastInfo({ ...manifest, models: { ...manifest.models, "icon-d2": { run: null, runStatus: "unknown", used: false } } });
    expect(info?.models.map((m) => m.id)).toEqual(["icon-ch1", "icon-ch2"]);
  });

  it("schreibt Zeiten in Schweizer Zeit und die Läufe in UTC", () => {
    expect(untilLabel("2026-12-10T09:00:00Z")).toBe("Do 10 Uhr");
    expect(forecastInfoLine(parseForecastInfo(manifest)!)).toBe(
      "Prognose: ICON-CH1 (Lauf 9.12. 00 UTC) · ICON-CH2 (Lauf 9.12. 00 UTC, abgeleitet)",
    );
  });
});

it("DWD-only forecast ends at run +48 h and names D2 in the source line", () => {
  const end = "2026-12-11T00:00:00Z";
  const info = parseForecastInfo({ ...manifest, horizon: { end }, models: {
    "icon-d2": { used: true, run: "2026-12-09T00:00:00Z", runStatus: "confirmed",
                 firstFrame: "2026-12-09T04:00:00Z", lastFrame: end },
  } });
  expect(info?.models.map((m) => m.id)).toEqual(["icon-d2"]);
  expect(forecastCutoffMs(info, NOW)).toBe(Date.parse(end));
  expect(forecastInfoLine(info!)).toBe("Prognose: ICON-D2 (Lauf 9.12. 00 UTC)");
});
