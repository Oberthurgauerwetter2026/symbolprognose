import { describe, expect, it } from "vitest";
import { showsTestWarnings } from "./warning-test";

describe("test warnings stay on the new site", () => {
  it("shows them on the new home and product pages", () => {
    expect(showsTestWarnings("/")).toBe(true);
    expect(showsTestWarnings("/karten/warnungen")).toBe(true);
    expect(showsTestWarnings("/karten/region")).toBe(true);
    expect(showsTestWarnings("/karten/lokal")).toBe(true);
  });
  it("never shows them in WordPress embeds or legacy pages", () => {
    expect(showsTestWarnings("/embed/warnungen")).toBe(false);
    expect(showsTestWarnings("/embed/widget-warnungen")).toBe(false);
    expect(showsTestWarnings("/embed/region")).toBe(false);
    expect(showsTestWarnings("/embed/all")).toBe(false);
    expect(showsTestWarnings("/warnkarte")).toBe(false);
    expect(showsTestWarnings("/karte")).toBe(false);
  });
});
