import { createServerFn } from '@tanstack/react-start';
import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { loadClimate, loadClimateRegion, loadClimateYears } from './climate-monitor.server';

export const getClimateMonitor = createServerFn({ method: 'GET' })
  .inputValidator((input: unknown) => z.object({ stationId: z.string().uuid().optional(), year: z.number().int().optional() }).parse(input))
  .handler(async ({ data }) => loadClimate(data.stationId, data.year));

export const climateQuery = (stationId?: string, year?: number) => queryOptions({
  queryKey: ['climate-monitor', stationId ?? 'default', year ?? 'current'],
  queryFn: () => getClimateMonitor({ data: { ...(stationId ? { stationId } : {}), ...(year ? { year } : {}) } }),
  staleTime: 300_000,
});

export const getClimateRegion = createServerFn({ method: 'GET' })
  .inputValidator((input: unknown) => z.object({ year: z.number().int().optional() }).parse(input))
  .handler(async ({ data }) => loadClimateRegion(data.year));

export const climateRegionQuery = (year?: number) => queryOptions({
  queryKey: ['climate-region', year ?? 'current'],
  queryFn: () => getClimateRegion({ data: year ? { year } : {} }),
  staleTime: 300_000,
});

export const getClimateYears = createServerFn({ method: 'GET' })
  .handler(async () => loadClimateYears());

export const climateYearsQuery = () => queryOptions({
  queryKey: ['climate-years'],
  queryFn: () => getClimateYears(),
  staleTime: 600_000,
});
