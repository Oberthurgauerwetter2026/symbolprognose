ALTER TABLE public.station_temperature_norms
  ADD COLUMN rain_months double precision[] CHECK (rain_months IS NULL OR array_length(rain_months, 1) = 12),
  ADD COLUMN rain_year double precision;
COMMENT ON COLUMN public.station_temperature_norms.rain_months IS 'Standortbezogene Niederschlagsnorm 1991-2020: zwölf Monatssummen in mm aus MeteoSchweiz RnormM9120 (1-km-Raster LV95, gleiche Zelle wie die Temperatur).';
COMMENT ON COLUMN public.station_temperature_norms.rain_year IS 'Jahressumme in mm aus MeteoSchweiz RnormY9120; nur zur Kontrolle, der Vergleich rechnet mit den Monatssummen.';
COMMENT ON TABLE public.station_temperature_norms IS 'Standortbezogene Temperatur- und Niederschlagsnorm je Station aus dem MeteoSchweiz-Raster (scripts/build_station_temp_norms.py); °C bzw. mm, Zellmittelpunkt in LV95.';

UPDATE public.station_temperature_norms t SET rain_months = v.m, rain_year = v.y, updated_at = now()
FROM (VALUES
  ('69a6f29c-6603-43fe-90a7-c92796183531'::uuid, ARRAY[53.86,53.61,61.67,69.10,108.34,116.33,115.62,119.75,87.03,74.93,68.54,75.40]::double precision[], 1002.70::double precision),
  ('ba4b631b-cf76-4b79-8f0d-4f9a334e02a4'::uuid, ARRAY[53.10,52.72,60.06,67.38,105.04,115.86,116.33,116.46,85.10,72.70,67.60,74.39]::double precision[], 981.38),
  ('6a6d8137-9ce5-4292-a2a8-1c89c0d70be7'::uuid, ARRAY[54.92,55.21,67.34,75.87,118.18,132.07,132.60,139.78,100.84,81.21,75.67,74.96]::double precision[], 1083.06),
  ('03528d1a-939b-4410-9155-9f44c1ea8a8d'::uuid, ARRAY[54.96,53.65,58.36,65.42,96.88,103.33,104.05,100.26,75.30,71.11,65.92,76.43]::double precision[], 975.10),
  ('08a9336c-79c7-4b31-9fad-8db3feb2ad84'::uuid, ARRAY[54.06,53.99,63.33,71.61,112.54,121.22,122.34,125.89,90.92,76.83,70.25,75.68]::double precision[], 1037.62),
  ('49335a93-c655-4459-a1be-45a7cedad550'::uuid, ARRAY[56.57,55.30,63.22,71.08,109.66,114.25,113.05,117.99,86.84,75.35,68.96,76.73]::double precision[], 994.57),
  ('2f0d7491-788a-494c-a03c-0b4fc96460e5'::uuid, ARRAY[55.22,54.82,64.37,73.86,115.97,124.00,126.46,130.13,94.97,78.88,71.97,76.18]::double precision[], 1074.06),
  ('22222222-2222-4222-8222-222222222222'::uuid, ARRAY[55.17,54.92,64.63,72.68,114.46,124.26,125.89,123.46,92.64,76.45,68.91,76.25]::double precision[], 1020.28),
  ('11111111-1111-4111-8111-111111111111'::uuid, ARRAY[54.61,53.55,59.25,66.98,102.12,110.56,111.15,109.63,80.75,72.20,67.82,75.59]::double precision[], 986.84)
) AS v(id, m, y) WHERE t.station_id = v.id;