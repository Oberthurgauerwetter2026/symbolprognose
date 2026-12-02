-- Duplicate of the unique (station_id, measured_at) index; a btree is read in both directions.
DROP INDEX IF EXISTS public.readings_station_time_idx;