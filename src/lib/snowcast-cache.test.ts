import { describe, it, expect, vi } from "vitest";
import { SECTION_CACHE, cachedLoad, type CacheRule, type CacheStore } from "./snowcast-cache";

const RULE: CacheRule = { prefix: "t:", freshMs: 45 * 60_000, staleMs: 6 * 3_600_000, max: 3 };
const MIN = 60_000;

function memory(limit = Infinity): CacheStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    removeItem: (k) => { map.delete(k); },
    setItem: (k, v) => { if (!map.has(k) && map.size >= limit) throw new Error("QuotaExceededError"); map.set(k, v); },
  };
}

describe("snowcast-cache", () => {
  it("verwendet alte CH1-Bodenwerte nach der D2-Umstellung nicht weiter", async () => {
    const store = memory();
    store.setItem("snowcast-data-v1:a", JSON.stringify({ at: 0, data: "CH1" }));
    const load = vi.fn(async () => "D2");
    expect(await cachedLoad(store, SECTION_CACHE, "a", load, () => 60_000)).toBe("D2");
    expect(load).toHaveBeenCalledTimes(1);
  });
  it("fragt innert 45 Minuten nicht erneut ab, danach wieder", async () => {
    const store = memory(), load = vi.fn(async () => ({ v: load.mock.calls.length }));
    let now = 0;
    expect(await cachedLoad(store, RULE, "a", load, () => now)).toEqual({ v: 1 });
    now = 44 * MIN;
    expect(await cachedLoad(store, RULE, "a", load, () => now)).toEqual({ v: 1 });
    expect(load).toHaveBeenCalledTimes(1);
    now = 46 * MIN;
    expect(await cachedLoad(store, RULE, "a", load, () => now)).toEqual({ v: 2 });
    expect(load).toHaveBeenCalledTimes(2);
  });
  it("lädt jede Strecke für sich", async () => {
    const store = memory(), load = vi.fn(async () => 1);
    await cachedLoad(store, RULE, "a", load, () => 0);
    await cachedLoad(store, RULE, "b", load, () => 0);
    expect(load).toHaveBeenCalledTimes(2);
  });
  it("zeigt bei gesperrter Abfrage den letzten Stand bis 6 Stunden, danach den Fehler", async () => {
    const store = memory();
    await cachedLoad(store, RULE, "a", async () => "alt", () => 0);
    const fail = async () => { throw new Error("429"); };
    expect(await cachedLoad(store, RULE, "a", fail, () => 5 * 60 * MIN)).toBe("alt");
    await expect(cachedLoad(store, RULE, "a", fail, () => 7 * 60 * MIN)).rejects.toThrow("429");
  });
  it("behält höchstens drei Strecken und lässt fremde Einträge stehen", async () => {
    const store = memory();
    store.setItem("anderes", "x");
    for (const [i, k] of ["a", "b", "c", "d"].entries()) await cachedLoad(store, RULE, k, async () => k, () => i * MIN);
    expect([...store.map.keys()].sort()).toEqual(["anderes", "t:b", "t:c", "t:d"]);
  });
  it("liefert die Daten auch bei vollem oder fehlendem Speicher", async () => {
    expect(await cachedLoad(memory(0), RULE, "a", async () => "neu", () => 0)).toBe("neu");
    expect(await cachedLoad(null, RULE, "a", async () => "neu", () => 0)).toBe("neu");
  });
});
