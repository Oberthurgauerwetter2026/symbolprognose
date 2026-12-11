import { createServerFn } from '@tanstack/react-start';
import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { loadClimate } from './climate-monitor.server';

export const getClimateMonitor = createServerFn({ method: 'GET' })
  .inputValidator((input: unknown) => z.object({ stationId: z.string().uuid().optional(), year: z.number().int().optional() }).parse(input))
  .handler(async ({ data }) => loadClimate(data.stationId, data.year));

export const climateQuery = (stationId?: string, year?: number) => queryOptions({
  queryKey: ['climate-monitor', stationId ?? 'default', year ?? 'current'],
  queryFn: () => getClimateMonitor({ data: { ...(stationId ? { stationId } : {}), ...(year ? { year } : {}) } }),
  staleTime: 300_000,
});
