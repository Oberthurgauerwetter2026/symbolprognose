import { describe, expect, it } from "vitest";
import { nearbySnowcastPlace } from "./snowcast-places";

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