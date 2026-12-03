import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { satelliteFrameOpacity, shouldRetainSatelliteFrame } from "./satellite-frame-cache";

describe("Satelliten-Zeitschritte ohne Leerblitz", () => {
  it("hält den aktiven Zeitschritt bis zum fertigen Laden unsichtbar", () => {
    assert.equal(satelliteFrameOpacity(true, false), 0);
    assert.equal(satelliteFrameOpacity(true, true), 1);
  });

  it("lässt nicht aktive Zeitschritte auch nach dem Laden unsichtbar", () => {
    assert.equal(satelliteFrameOpacity(false, true), 0);
  });

  it("behält geladene Handy-Zeitschritte ausserhalb des Lade-Fensters", () => {
    assert.equal(shouldRetainSatelliteFrame(false, true, true), true);
    assert.equal(shouldRetainSatelliteFrame(false, false, true), false);
  });

  it("behält die bisherige Speicherbremse ohne Handy-Rückhaltung", () => {
    assert.equal(shouldRetainSatelliteFrame(false, true, false), false);
    assert.equal(shouldRetainSatelliteFrame(true, false, false), true);
  });
});
