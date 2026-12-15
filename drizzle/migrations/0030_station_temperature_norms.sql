CREATE TABLE public.station_temperature_norms (
  station_id uuid PRIMARY KEY REFERENCES public.stations(id) ON DELETE CASCADE,
  months double precision[] NOT NULL CHECK (array_length(months, 1) = 12),
  year double precision NOT NULL,
  period_from integer NOT NULL DEFAULT 1991,
  period_to integer NOT NULL DEFAULT 2020,
  cell_e integer NOT NULL,
  cell_n integer NOT NULL,
  source text NOT NULL DEFAULT 'MeteoSchweiz TnormM9120/TnormY9120, 1-km-Raster LV95',
  source_generated date,
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.station_temperature_norms IS 'Standortbezogene Temperaturnorm je Station aus dem MeteoSchweiz-Raster (scripts/build_station_temp_norms.py); °C, Zellmittelpunkt in LV95.';
GRANT ALL ON public.station_temperature_norms TO service_role;
ALTER TABLE public.station_temperature_norms ENABLE ROW LEVEL SECURITY;

INSERT INTO public.station_temperature_norms (station_id, months, year, cell_e, cell_n, source_generated) VALUES
  ('69a6f29c-6603-43fe-90a7-c92796183531', ARRAY[1.0337,1.6801,5.5969,9.5091,13.7985,17.5003,19.1954,18.7196,14.5023,9.9982,5.0486,1.8431]::double precision[], 9.8824, 2741500, 1268500, '2026-01-12'),
  ('ba4b631b-cf76-4b79-8f0d-4f9a334e02a4', ARRAY[1.0599,1.6858,5.6015,9.5117,13.8075,17.5136,19.2087,18.7231,14.5101,9.9931,5.0679,1.8623]::double precision[], 9.8924, 2743500, 1271500, '2026-01-12'),
  ('6a6d8137-9ce5-4292-a2a8-1c89c0d70be7', ARRAY[1.193,1.926,5.8726,9.7875,14.0425,17.7209,19.4175,18.9791,14.7721,10.2765,5.2473,2.0271]::double precision[], 10.1106, 2751500, 1262500, '2026-01-12'),
  ('03528d1a-939b-4410-9155-9f44c1ea8a8d', ARRAY[1.0353,1.6562,5.57,9.4794,13.7762,17.482,19.1772,18.685,14.4725,9.9564,5.039,1.8336]::double precision[], 9.8612, 2735500, 1276500, '2026-01-12'),
  ('08a9336c-79c7-4b31-9fad-8db3feb2ad84', ARRAY[1.0786,1.7407,5.6663,9.5922,13.8746,17.5964,19.2908,18.8474,14.6258,10.0732,5.1006,1.8933]::double precision[], 9.9524, 2746500, 1266500, '2026-01-12'),
  ('49335a93-c655-4459-a1be-45a7cedad550', ARRAY[0.8325,1.537,5.4648,9.4023,13.6854,17.3865,19.0748,18.6266,14.3705,9.9186,4.8365,1.6269]::double precision[], 9.7609, 2730500, 1269500, '2026-01-12'),
  ('2f0d7491-788a-494c-a03c-0b4fc96460e5', ARRAY[0.9728,1.6297,5.5358,9.4623,13.735,17.4666,19.1693,18.7577,14.5469,9.9813,4.997,1.7983]::double precision[], 9.8346, 2746500, 1263500, '2026-01-12'),
  ('22222222-2222-4222-8222-222222222222', ARRAY[0.7184,1.3924,5.2625,9.1665,13.4298,17.0982,18.8072,18.3755,14.1587,9.7601,4.7434,1.5596]::double precision[], 9.5575, 2737500, 1263500, '2026-01-12'),
  ('11111111-1111-4111-8111-111111111111', ARRAY[0.922,1.5071,5.3909,9.2846,13.5838,17.2829,18.987,18.4912,14.2953,9.809,4.9178,1.7237]::double precision[], 9.6989, 2738500, 1273500, '2026-01-12');