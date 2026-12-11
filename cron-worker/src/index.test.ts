import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "./index";

const env: Env = {
  TARGET_URL: "https://example.test/radar",
  OPENMETEO_TARGET_URL: "https://example.test/openmeteo",
  MCH_TARGET_URL: "https://example.test/mch",
  RADAR_TRIGGER_SECRET: "test-only-secret",
};

afterEach(() => vi.unstubAllGlobals());

describe("remaining import triggers", () => {
  it("triggers radar, Open-Meteo and MCH at the full hour without AROME", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      return new Response("{}", { status: 202 });
    });
    const pending: Promise<unknown>[] = [];
    await worker.scheduled(
      { cron: "*/5 * * * *", scheduledTime: Date.parse("2026-12-11T13:00:00Z") } as ScheduledEvent,
      env,
      { waitUntil: (promise: Promise<unknown>) => pending.push(promise) } as unknown as ExecutionContext,
    );
    await Promise.all(pending);
    expect(urls.sort()).toEqual([env.TARGET_URL, env.OPENMETEO_TARGET_URL, env.MCH_TARGET_URL].sort());
  });

  it("no longer accepts the removed manual import", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const response = await worker.fetch(new Request("https://example.test/run/arome", {
      method: "POST", headers: { "x-trigger-secret": env.RADAR_TRIGGER_SECRET },
    }), env);
    expect(response.status).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("still requires authorization", async () => {
    const response = await worker.fetch(new Request("https://example.test/run", { method: "POST" }), env);
    expect(response.status).toBe(401);
  });
});