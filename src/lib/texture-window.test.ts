import { describe, expect, it } from "vitest";
import { frameRate, outsideWindow, textureWindow } from "./texture-window";

const steps = Array.from({ length: 10 }, (_, i) => [`f${i}`, i < 3 ? `p${i}` : null]);

describe("textureWindow", () => {
  it("lädt den gezeigten Schritt zuerst, dann vorwärts, zuletzt rückwärts", () => {
    expect(textureWindow(steps, 4, 2, 1)).toEqual(["f4", "f5", "f6", "f3"]);
  });
  it("nimmt Phasenbilder mit und nennt jede Adresse nur einmal", () => {
    const shared = [["a", "ph"], ["b", "ph"], ["b", "ph"]];
    expect(textureWindow(shared, 0, 2, 0)).toEqual(["a", "ph", "b"]);
  });
  it("greift am Filmende wieder auf den Anfang vor", () => {
    expect(textureWindow(steps, 8, 3, 0)).toEqual(["f8", "f9", "f0", "p0", "f1", "p1"]);
  });
  it("begrenzt die Zahl der Bilder, egal wie lang der Film ist", () => {
    const long = Array.from({ length: 400 }, (_, i) => [`f${i}`]);
    expect(textureWindow(long, 200, 40, 8)).toHaveLength(49);
  });
  it("kommt mit kurzen Filmen und Randwerten zurecht", () => {
    expect(textureWindow([], 3)).toEqual([]);
    expect(textureWindow([["x"]], 5, 40, 8)).toEqual(["x"]);
    expect(textureWindow(steps, -2, 1, 4)).toEqual(["f0", "p0", "f1", "p1"]);
  });
});

describe("outsideWindow", () => {
  it("gibt nur frei, was nicht mehr im Fenster liegt", () => {
    expect(outsideWindow(["a", "b", "c"], ["b", "d"])).toEqual(["a", "c"]);
  });
});

describe("frameRate", () => {
  it("misst gleichmässige 60 Bilder je Sekunde", () => {
    const t = Array.from({ length: 61 }, (_, i) => i * (1000 / 60));
    expect(frameRate(t)).toEqual({ fps: 60, slow: 0, frames: 60 });
  });
  it("zählt lange Bilder und übergeht Pausen", () => {
    expect(frameRate([0, 16, 32, 82, 98, 1098, 1114])).toEqual({ fps: 44, slow: 1, frames: 5 });
  });
});
