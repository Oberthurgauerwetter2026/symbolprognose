import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { createSumsCache } from "./sums-cache";

describe("sums refresh", () => {
  it("returns recent data immediately and registers a refresh", async () => {
    const get = createSumsCache<number>(30 * 60_000, 60 * 60_000);
    await get(async () => 1, 0);
    const tasks: Promise<unknown>[] = [];
    assert.equal(await get(async () => 2, 31 * 60_000, p => tasks.push(p)), 1);
    await Promise.all(tasks);
    assert.equal(await get(async () => 3, 32 * 60_000), 2);
  });
  it("never serves old data beyond one hour", async () => {
    const get = createSumsCache<number>(30 * 60_000, 60 * 60_000);
    await get(async () => 1, 0);
    assert.equal(await get(async () => 2, 61 * 60_000, () => {}), 2);
  });
  it("awaits refresh when no managed background lifetime exists", async () => {
    const get = createSumsCache<number>(30 * 60_000, 60 * 60_000);
    await get(async () => 1, 0);
    assert.equal(await get(async () => 2, 31 * 60_000), 2);
  });
  it("gives every concurrent request its own load instead of a shared promise", async () => {
    const get = createSumsCache<number>(30 * 60_000, 60 * 60_000);
    let loads = 0;
    let release: (v: number) => void = () => {};
    const first = get(() => { loads++; return new Promise<number>(r => { release = r; }); }, 0);
    const second = get(async () => { loads++; return 7; }, 0);
    assert.equal(await second, 7);
    assert.equal(loads, 2);
    release(7);
    assert.equal(await first, 7);
  });
  it("starts one background refresh for parallel requests on recent data", async () => {
    const get = createSumsCache<number>(30 * 60_000, 60 * 60_000);
    await get(async () => 1, 0);
    let loads = 0;
    const tasks: Promise<unknown>[] = [];
    let release: (v: number) => void = () => {};
    const load = () => { loads++; return new Promise<number>(r => { release = r; }); };
    assert.equal(await get(load, 31 * 60_000, p => tasks.push(p)), 1);
    assert.equal(await get(load, 31 * 60_000 + 5, p => tasks.push(p)), 1);
    assert.equal(loads, 1);
    release(2);
    await Promise.all(tasks);
    assert.equal(await get(load, 32 * 60_000), 2);
  });
});
