import { describe, it, expect } from "vitest";
import type { Level } from "./snowcast";
import type { Column, SectionHour } from "./snowcast-data";
import { forecastFromNow, sectionTimeAt, HIGH_TOP, simpleTicks, flowStep, precipParticleCount, sectionWind, zoneRgba, zoneSide, autoTop, fitLabels, axisTicks, dayPart, blendHour, dryLine, groundPhase, hourPreview, inversionLayers, kmStep, lerpAngle, lineTrend, placeOutlook, monotonePath, phaseRgb, probeAt, routeSegments, sectionSummary, smoothPath, snowChance, strongestDrop, tempRgb } from "./snowcast-view";
import { DISPLAY_SCALE, FZRA_SCALE, SLEET_SCALE, SNOW_SCALE } from "./radar-palette";

const lv = (z: number, t: number, wd = 0): Level => ({ z, t, rh: 100, ws: 20, wd });
const col = (km: number, ground: number, t0: number, precip: number, wd = 0): Column => ({
  sample: { lat: 47.5, lon: 9 + km / 100, km }, ground, t2: t0, rh2: 100, precip, snow: 0,
  // 6.5 K pro km, gesättigt: Feuchtkugel = Temperatur
  levels: [0, 500, 1000, 2000, 3000].map((d) => lv(ground + d, t0 - d * 0.0065, wd)),
});
const hour = (cols: Column[]): SectionHour => ({ time: "2026-12-12T12:00", columns: cols });

describe("snowcast-view", () => {
  it("zeigt bei mehr Niederschlag mehr Teilchen und bei trockenen/fehlenden Werten keine", () => {
    expect(precipParticleCount(3, 100)).toBeGreaterThan(precipParticleCount(1, 100));
    expect(precipParticleCount(1, 100)).toBeGreaterThan(precipParticleCount(0.1, 100));
    expect(precipParticleCount(0, 100)).toBe(0);
    expect(precipParticleCount(null, 100)).toBe(0);
  });
  it("projiziert Wind auf die Strecke: Westwind ostwärts, Ostwind westwärts, Querwind ohne Bewegung", () => {
    expect(sectionWind(20, 270, 90)).toBeCloseTo(20);
    expect(sectionWind(20, 90, 90)).toBeCloseTo(-20);
    expect(sectionWind(20, 0, 90)).toBeCloseTo(0);
  });
  it("Windteilchen ziehen mit dem Wind und gleiten nur bodennah am Hang mit", () => {
    // Bildschirm: y wächst nach unten, slope < 0 = Gelände steigt nach rechts an
    const up = flowStep(20, -0.5, 0, 1), high = flowStep(20, -0.5, 3000, 1), back = flowStep(-20, -0.5, 0, 1);
    expect(up.dx).toBeGreaterThan(0);
    expect(up.dy).toBeLessThan(0);
    expect(Math.abs(high.dy)).toBeLessThan(Math.abs(up.dy) * 0.1);
    expect(back.dx).toBeCloseTo(-up.dx);
    expect(back.dy).toBeGreaterThan(0);
    expect(flowStep(0, -0.5, 0, 1)).toEqual({ dx: 0, dy: 0 });
    expect(flowStep(NaN, 0, 100, 1)).toEqual({ dx: 0, dy: 0 });
    expect(flowStep(400, 0, 100, 1).dx).toBe(flowStep(200, 0, 100, 1).dx);
  });
  it("überblendet Windrichtungen über den kürzeren Bogen", () => {
    expect(lerpAngle(350, 10, 0.5)).toBeCloseTo(0, 5);
    expect(lerpAngle(90, 180, 0.5)).toBeCloseTo(135, 5);
  });
  it("blendHour liegt zwischen beiden Stunden und lässt die Enden unverändert", () => {
    const a = hour([col(0, 400, 6, 0), col(10, 400, 6, 0)]), b = hour([col(0, 400, 2, 2), col(10, 400, 2, 2)]);
    expect(blendHour(a, b, 0)).toBe(a);
    expect(blendHour(a, b, 1)).toBe(b);
    const m = blendHour(a, b, 0.5);
    expect(m.columns[0]!.t2).toBeCloseTo(4, 5);
    expect(m.columns[0]!.precip).toBeCloseTo(1, 5);
    expect(m.columns[0]!.levels[2]!.t).toBeCloseTo(4 - 6.5, 5);
  });
  it("blendHour springt statt zu mischen, wenn die Säulen nicht zusammenpassen", () => {
    const a = hour([col(0, 400, 6, 0)]), b = hour([col(0, 400, 2, 0), col(10, 400, 2, 0)]);
    expect(blendHour(a, b, 0.4)).toBe(a);
    expect(blendHour(a, b, 0.6)).toBe(b);
  });
  it("smoothPath läuft durch alle Stützpunkte", () => {
    const d = smoothPath([[0, 0], [10, 5], [20, 0]]);
    expect(d.startsWith("M0.0,0.0")).toBe(true);
    expect(d).toContain(" 10.0,5.0");
    expect(d.endsWith("20.0,0.0")).toBe(true);
    expect(smoothPath([])).toBe("");
  });
  it("Temperaturfarben: kalt blau, warm rötlich", () => {
    const c = tempRgb(-15), w = tempRgb(15);
    expect(c[2]).toBeGreaterThan(c[0]);
    expect(w[0]).toBeGreaterThan(w[2]);
    expect(tempRgb(-80)).toEqual(tempRgb(-25));
  });
  it("Niederschlagsart am Boden folgt der Schneefallgrenze", () => {
    expect(groundPhase({ freezing: 400, wetBulbZero: 400, snowLine: 400, snowLow: 400, snowHigh: 400, inversion: false }, 400)).toBe("snow");
    expect(groundPhase({ freezing: 900, wetBulbZero: 700, snowLine: 550, snowLow: 410, snowHigh: 700, inversion: false }, 400)).toBe("sleet");
    expect(groundPhase({ freezing: 1500, wetBulbZero: 1300, snowLine: 1200, snowLow: 1100, snowHigh: 1300, inversion: false }, 400)).toBe("rain");
  });
  it("Zusammenfassung: trocken, Regen, Schnee bis zum Boden, gemischt", () => {
    const dry = sectionSummary(hourPreview(hour([col(0, 400, 6, 0), col(10, 400, 6, 0)])));
    expect(dry.icon).toBe("dry");
    expect(dry.detail).toContain("Schneefallgrenze");
    const rain = sectionSummary(hourPreview(hour([col(0, 400, 6, 1), col(10, 400, 6, 1)])));
    expect(rain.icon).toBe("rain");
    // 6 °C am Boden, 6.5 K/km: +1 °C liegt rund 770 m über dem Boden
    expect(rain.detail).toContain("1'150 m");
    const snow = sectionSummary(hourPreview(hour([col(0, 400, -2, 1), col(10, 400, -2, 1)])));
    expect(snow.icon).toBe("snow");
    expect(snow.title).toBe("Schneefall bis in tiefe Lagen");
    const mixed = sectionSummary(hourPreview(hour([col(0, 400, 6, 1), col(10, 1500, -2, 1)])));
    expect(mixed.icon).toBe("mixed");
  });
  it("hourPreview zählt nur nasse Stützpunkte als Niederschlagsart", () => {
    const p = hourPreview(hour([col(0, 400, -2, 0), col(10, 400, 6, 0.05)]));
    expect(p.phases).toEqual([]);
    expect(p.allToGround).toBe(false);
    expect(p.precipMax).toBeCloseTo(0.05, 5);
  });
  it("probeAt mischt zwischen zwei Säulen und fällt unter dem Boden auf die Geländehöhe", () => {
    const h = hour([col(0, 400, 6, 0), col(10, 600, 2, 0)]);
    const an = h.columns.map(() => ({ freezing: 1000, wetBulbZero: 900, snowLine: 800, snowLow: 700, snowHigh: 900, inversion: false }));
    const p = probeAt(h, an, 5, 100)!;
    expect(p.ground).toBeCloseTo(500, 5);
    expect(p.z).toBeCloseTo(500, 5);
    expect(p.lon).toBeCloseTo(9.05, 5);
    const g = probeAt(h, an, 0, null)!;
    expect(g.t).toBeCloseTo(6, 5);
    expect(g.snowLine).toBe(800);
  });
  it("Phasenfarben sind die Radar-Farben", () => {
    expect(phaseRgb("rain", 0.1)).toEqual(DISPLAY_SCALE[0]!.rgb);
    expect(phaseRgb("rain", 1)).toEqual(DISPLAY_SCALE[2]!.rgb);
    expect(phaseRgb("snow", 0.5)).toEqual(SNOW_SCALE[0]!.rgb);
    expect(phaseRgb("snow", 3)).toEqual(SNOW_SCALE[1]!.rgb);
    expect(phaseRgb("sleet", 0.5)).toEqual(SLEET_SCALE[0]!.rgb);
    expect(phaseRgb("freezing", 2)).toEqual(FZRA_SCALE[1]!.rgb);
  });
  it("Regen auf Frost am Boden gilt als gefrierender Regen, aber nur bis 800 m", () => {
    const a = { freezing: 1500, wetBulbZero: 1300, snowLine: 1200, snowLow: 1100, snowHigh: 1300, inversion: true };
    expect(groundPhase(a, 400, -1)).toBe("freezing");
    expect(groundPhase(a, 400, 0.5)).toBe("rain");
    expect(groundPhase(a, 900, -1)).toBe("rain");
  });
  it("monotonePath trifft die Stützpunkte und schwingt nicht über", () => {
    const d = monotonePath([[0, 0], [10, 0], [20, 10], [30, 10]]);
    expect(d.startsWith("M0.0,0.0")).toBe(true);
    expect(d.endsWith("30.0,10.0")).toBe(true);
    const ys = [...d.matchAll(/,(-?[\d.]+)/g)].map((m) => +m[1]!);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys)).toBeLessThanOrEqual(10);
    expect(monotonePath([])).toBe("");
  });
  it("Höhenachse passt sich Gelände und Schneefallgrenze an", () => {
    expect(autoTop(600, 700)).toBe(1500);
    expect(autoTop(600, 1900)).toBe(2500);
    expect(autoTop(2500, 1000)).toBe(3000);
    expect(autoTop(2500, 3900)).toBe(4000);
    expect(axisTicks(1500)).toEqual([250, 500, 750, 1000, 1250, 1500]);
    expect(axisTicks(4000)).toEqual([1000, 2000, 3000, 4000]);
  });
  it("Höhenschalter reicht bis 5'000 m mit Tausender-Marken, Automatik bleibt darunter", () => {
    expect(HIGH_TOP).toBe(5000);
    expect(simpleTicks(HIGH_TOP)).toEqual([1000, 2000, 3000, 4000, 5000]);
    expect(simpleTicks(2000)).toEqual([500, 1000, 1500, 2000]);
    expect(autoTop(4000, 4800)).toBeLessThan(HIGH_TOP);
  });
  it("erkennt Inversionen und Kaltluftseen", () => {
    const normal = [lv(400, 5), lv(900, 2), lv(1500, -2)];
    expect(inversionLayers(normal, 400)).toEqual([]);
    const lake = inversionLayers([lv(400, -3), lv(700, 1), lv(1500, -3)], 400);
    expect(lake).toHaveLength(1);
    expect(lake[0]).toMatchObject({ base: 400, top: 700, groundBased: true });
    expect(lake[0]!.dT).toBeCloseTo(4, 5);
    const aloft = inversionLayers([lv(400, 4), lv(900, 1), lv(1300, 3), lv(2000, -2)], 400);
    expect(aloft).toHaveLength(1);
    expect(aloft[0]).toMatchObject({ base: 900, top: 1300, groundBased: false });
  });
  it("Schneeanteil aus der Feuchtkugeltemperatur", () => {
    expect(snowChance(-1)).toBe(100);
    expect(snowChance(0)).toBe(100);
    expect(snowChance(1)).toBe(50);
    expect(snowChance(2)).toBe(0);
    expect(snowChance(5)).toBe(0);
  });
  it("dryLine liegt bei +1 °C Lufttemperatur", () => {
    // 6.5 K/km ab 400 m mit 6 °C: +1 °C nach 769 m
    expect(dryLine(col(0, 400, 6, 0).levels, 400)).toBeCloseTo(400 + 5 / 0.0065, 0);
    expect(dryLine(col(0, 400, -2, 0).levels, 400)).toBe(400);
  });
  it("findet das stärkste Absinken der Schneefallgrenze", () => {
    const lines = [[1200, 1200], [1150, 1100], [1100, 900], [1100, 600], [1100, 600]];
    expect(strongestDrop(lines)).toEqual({ from: 0, to: 3, col: 1, drop: 600 });
    expect(strongestDrop([[1200], [1150], [1100], [1100]])).toBeNull();
  });
  it("teilt die Strecke nach Farben und legt gleiche Nachbarn zusammen", () => {
    const pts = [{ lat: 47.5, lon: 9 }, { lat: 47.5, lon: 9.4 }];
    const smp = [0, 10, 20, 30].map((km) => ({ lat: 47.5, lon: 9 + (0.4 * km) / 30, km }));
    const segs = routeSegments(pts, smp, ["a", "a", "b", "a"]);
    expect(segs.map((s) => s.color)).toEqual(["a", "b", "a"]);
    expect(segs[0]!.positions[0]).toEqual([47.5, 9]);
    expect(segs[0]!.positions.at(-1)).toEqual(segs[1]!.positions[0]);
    expect(segs[2]!.positions.at(-1)![1]).toBeCloseTo(9.4, 2);
    expect(kmStep(25)).toBe(5);
    expect(kmStep(60)).toBe(10);
    expect(kmStep(300)).toBe(50);
  });
  it("lineTrend meldet Sinken, Steigen und Gleichbleiben der Schneefallgrenze", () => {
    expect(lineTrend([1200, 1100, 700, 900], 0)).toEqual({ dir: "down", at: 2, to: 700 });
    expect(lineTrend([600, 700, 1300], 0)).toEqual({ dir: "up", at: 2, to: 1300 });
    expect(lineTrend([800, 850, 900], 0)).toEqual({ dir: "steady", at: 0, to: 800 });
    // nur innerhalb des Zeitfensters
    expect(lineTrend([1000, 1000, 1000, 300], 0, 2)?.dir).toBe("steady");
    expect(lineTrend([null, 500], 0)).toBeNull();
  });
  it("Ortsangaben bleiben im Bild und überlappen nicht", () => {
    // Start am linken Rand: nicht abgeschnitten, sondern an den Rand geschoben
    expect(fitLabels([40, 200, 360], [100, 80, 100], 4, 398)).toEqual([4, 160, 298]);
    // Enge Nachbarn rücken auseinander, bleiben aber alle im Bild
    const tight = fitLabels([40, 90, 360], [100, 100, 100], 4, 398);
    expect(tight[0]).toBe(4);
    expect(tight[1]).toBe(112);
    // Zu wenig Platz: die engste Zwischenstation fällt weg, Start und Ziel bleiben
    const few = fitLabels([40, 80, 200, 360], [120, 120, 120, 120], 4, 398);
    expect(few).toEqual([4, null, 140, 278]);
    // Selbst zwei passen nicht: Start bleibt am Rand statt abgeschnitten
    expect(fitLabels([40, 360], [250, 250], 4, 398)[0]).toBe(4);
  });
  it("placeOutlook nennt die winterlichste Art am Ort und ihre erste Stunde", () => {
    expect(placeOutlook([null, "rain", "snow", "snow"], 0)).toEqual({ kind: "snow", at: 2 });
    expect(placeOutlook(["rain", "sleet", null], 0)).toEqual({ kind: "sleet", at: 1 });
    expect(placeOutlook([null, "rain"], 0)).toEqual({ kind: "rain", at: 1 });
    expect(placeOutlook([null, null], 0)).toEqual({ kind: "dry", at: null });
    // Schnee vor dem Startzeitpunkt oder nach dem Zeitfenster zählt nicht
    expect(placeOutlook(["snow", null, "rain", "snow"], 1, 1)).toEqual({ kind: "rain", at: 2 });
  });
  it("dayPart benennt Tagesabschnitte in Alltagssprache", () => {
    // 14.12.2026 ist ein Montag
    expect(dayPart(new Date(2026, 11, 14, 19))).toBe("Am Montagabend");
    expect(dayPart(new Date(2026, 11, 14, 7))).toBe("Am Montagmorgen");
    expect(dayPart(new Date(2026, 11, 14, 14))).toBe("Am Montagnachmittag");
    expect(dayPart(new Date(2026, 11, 14, 2))).toBe("In der Nacht auf Montag");
    expect(dayPart(new Date(2026, 11, 14, 23))).toBe("In der Nacht auf Dienstag");
  });
  it("Farbflächen folgen der Schneefallgrenze: darüber eisblau, darunter warm, trocken deutlich dezenter", () => {
    const up = zoneRgba(1600, 1000, 950, 1050, 1, 800), down = zoneRgba(500, 1000, 950, 1050, 1, 800);
    expect(up[2]).toBeGreaterThan(up[0]);
    expect(down[0]).toBeGreaterThan(down[2]);
    expect(zoneSide(1000, 1000, 950, 1050)).toBe(0.5);
    expect(zoneSide(700, 1000, 950, 1050)).toBe(0);
    expect(zoneSide(1300, 1000, 950, 1050)).toBe(1);
    // weicher Übergang statt Kante
    expect(zoneSide(1060, 1000, 950, 1050)).toBeGreaterThan(0.5);
    expect(zoneSide(1060, 1000, 950, 1050)).toBeLessThan(1);
    // sinkt die Grenze, wird dieselbe Höhe eisblau
    expect(zoneSide(800, 600, 550, 650)).toBe(1);
    expect(zoneRgba(1600, 1000, 950, 1050, 0, 800)[3]).toBeLessThan(up[3] / 2);
  });
});


describe("SnowCast nur Jetzt und Zukunft", () => {
  const raw = () => [10, 11, 12, 13].map((h) => ({ time: `2026-12-13T${h}:00:00Z`, columns: [col(0, 400, h, 1)] }));
  it("beginnt bei Jetzt mit interpoliertem Zustand, ohne vergangene Stunden", () => {
    const now = Date.parse("2026-12-13T11:37:00Z"), out = forecastFromNow(raw(), now);
    expect(out.map((h) => new Date(h.time).getTime())).toEqual([now, Date.parse("2026-12-13T12:00:00Z"), Date.parse("2026-12-13T13:00:00Z")]);
    expect(out[0]!.columns[0]!.t2).toBeCloseTo(11 + 37 / 60);
    expect(sectionTimeAt(out, 0)).toBe(now);
    expect(sectionTimeAt(out, 0.5)).toBe(Date.parse("2026-12-13T11:48:30Z"));
  });
  it("dupliziert die aktuelle volle Stunde nicht und behält zukünftige Modellwerte", () => {
    const source = raw(), out = forecastFromNow(source, Date.parse("2026-12-13T11:00:00Z"));
    expect(out).toEqual(source.slice(1));
    expect(out[1]).toBe(source[2]);
  });
  it("erfindet bei fehlender aktueller Abdeckung keinen Jetzt-Zustand", () => {
    expect(forecastFromNow([], Date.now())).toEqual([]);
    expect(forecastFromNow(raw(), Date.parse("2026-12-13T14:00:00Z"))).toEqual([]);
    expect(forecastFromNow(raw(), Date.parse("2026-12-13T09:00:00Z"))[0]!.time).toBe("2026-12-13T10:00:00Z");
  });
});
