import { queryOptions } from '@tanstack/react-query';
import { getStationRecords } from './station-records.functions';
export const recordsQuery = (stationId?: string) => queryOptions({
  queryKey: ['station-records', stationId ?? 'region'],
  queryFn: () => getStationRecords({ data: stationId ? { stationId } : {} }),
  staleTime: 300_000,
});
