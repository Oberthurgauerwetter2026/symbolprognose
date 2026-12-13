import { describe, expect, it } from "vitest";
import { PRESET_ROUTES, sampleStops } from "./snowcast";
import { nearbySnowcastPlace, snowcastPeaks } from "./snowcast-places";

describe("SnowCast Zwischenorte", () => {
  it("nennt reale Zwischenorte Erlen und Oberaach", () => {
    expect(nearbySnowcastPlace({ lat: 47.55045, lon: 9.22546 }, [])).toBe("Erlen");
    expect(nearbySnowcastPlace({ lat: 47.55731, lon: 9.26877 }, [])).toBe("Oberaach");
  });
  it("behält benannte Streckenorte auch ausserhalb der Region", () => {
    const bern = { lat: 46.948, lon: 7.4474, name: "Bern" };
    expect(nearbySnowcastPlace(bern, [bern])).toBe("Bern");
  });
  it("nennt bei kleinen Weilern das nahe Dorf statt des Detailnamens", () => {
    expect(nearbySnowcastPlace({ lat: 47.55109, lon: 9.21485 }, [])).toBe("Erlen");
    expect(nearbySnowcastPlace({ lat: 47.55935, lon: 9.28239 }, [])).toBe("Oberaach");
  });
  it("nennt bei einem Flurnamen das nahe Dorf", () => {
    expect(nearbySnowcastPlace({ lat: 47.54936, lon: 9.22327 }, [])).toBe("Erlen");
  });
  it("behält Weinfelden als benannten Streckenort", () => {
    const weinfelden = { lat: 47.5667, lon: 9.1, name: "Weinfelden" };
    expect(nearbySnowcastPlace(weinfelden, [weinfelden])).toBe("Weinfelden");
  });
  it("erfindet bei weiter entfernten Punkten keinen Ort", () => {
    expect(nearbySnowcastPlace({ lat: 46, lon: 7 }, [])).toBeNull();
  });
});

describe("SnowCast Bergorientierung", () => {
  it("projiziert den seitlichen Ottenberg nicht auf die Talstrecke", () => {
    const peaks = snowcastPeaks([{ lat: 47.5667, lon: 9.1067, km: 0 }, { lat: 47.5656, lon: 9.3789, km: 20 }]);
    expect(peaks).toEqual([]);
    expect(snowcastPeaks(sampleStops(PRESET_ROUTES.find((r) => r.id === "schweiz")!.points)).some((p) => p.name === "Ottenberg")).toBe(false);
  });
  it("beschriftet den Ottenberg auf der Thurtalstrecke, die ihn überquert", () => {
    expect(snowcastPeaks(sampleStops(PRESET_ROUTES[0]!.points)).map((p) => p.name)).toContain("Ottenberg");
  });
  it("ordnet einen tatsächlich geschnittenen Gipfel der Strecke zu", () => {
    expect(snowcastPeaks([{ lat: 47.2493, lon: 9.3, km: 0 }, { lat: 47.2493, lon: 9.4, km: 8 }])[0]).toMatchObject({ name: "Säntis", elev: 2502, lateral: false });
  });
  it("zeigt keine weit entfernten Berge oder Namen jenseits der Strecke", () => {
    expect(snowcastPeaks([{ lat: 46, lon: 7, km: 0 }, { lat: 46.1, lon: 7.1, km: 10 }])).toEqual([]);
    expect(snowcastPeaks([{ lat: 47.5826, lon: 9, km: 0 }, { lat: 47.5826, lon: 9.1, km: 8 }])).toEqual([]);
    expect(snowcastPeaks([])).toEqual([]);
  });
});