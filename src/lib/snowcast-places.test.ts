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
  it("erfindet bei weiter entfernten Punkten keinen Ort", () => {
    expect(nearbySnowcastPlace({ lat: 46, lon: 7 }, [])).toBeNull();
  });
});