import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { loadRecords } from './station-records.server';
export const getStationRecords = createServerFn({ method: 'GET' })
  .inputValidator((input: unknown) => z.object({ stationId: z.string().uuid().optional() }).parse(input))
  .handler(async ({ data }) => loadRecords(data.stationId));
