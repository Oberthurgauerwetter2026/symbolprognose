import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { RainCorrections } from "./rain-admin.server";

export type { RainCorrection, RainCorrections, RainDay } from "./rain-admin.server";

const password = z.string().max(200);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const stationId = z.string().uuid();

/** Redaktion: erfasste Regenkorrekturen und, für eine gewählte Station und einen Tag, Messwert und geltende Korrektur. */
export const getRainCorrections = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ password, stationId: stationId.optional(), day: day.optional() }).parse(input))
  .handler(async ({ data }): Promise<RainCorrections> => {
    const { assertAdmin } = await import("./warnings.server");
    assertAdmin(data.password);
    const { loadRainCorrections } = await import("./rain-admin.server");
    return loadRainCorrections(data.stationId, data.day);
  });

export const setRainCorrection = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ password, stationId, day, value: z.number().min(0).max(500) }).parse(input))
  .handler(async ({ data }): Promise<{ value: number }> => {
    const { assertAdmin } = await import("./warnings.server");
    assertAdmin(data.password);
    const { saveRainCorrection } = await import("./rain-admin.server");
    return saveRainCorrection(data.stationId, data.day, data.value);
  });

export const deleteRainCorrection = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ password, stationId, day }).parse(input))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const { assertAdmin } = await import("./warnings.server");
    assertAdmin(data.password);
    const { removeRainCorrection } = await import("./rain-admin.server");
    await removeRainCorrection(data.stationId, data.day);
    return { ok: true };
  });
