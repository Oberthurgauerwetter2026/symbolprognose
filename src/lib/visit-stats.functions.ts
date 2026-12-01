import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';

/** Öffentlich: zählt einen Seitenaufruf, optional als neuen Besucher des Tages. Speichert nichts über die Person. */
export const recordVisit = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => z.object({ visit: z.boolean() }).parse(input))
  .handler(async ({ data }) => {
    const { countVisit } = await import('./visit-stats.server');
    await countVisit(data.visit);
    return { ok: true as const };
  });

/** Redaktion: Tageszahlen der Besucherstatistik. */
export const getVisitStats = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => z.object({ password: z.string().max(200) }).parse(input))
  .handler(async ({ data }) => {
    const { assertAdmin } = await import('./warnings.server');
    assertAdmin(data.password);
    const { readVisitStats } = await import('./visit-stats.server');
    return readVisitStats();
  });
