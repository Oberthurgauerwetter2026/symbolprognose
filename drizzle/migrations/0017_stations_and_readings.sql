CREATE TABLE public.stations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  lat double precision NOT NULL,
  lon double precision NOT NULL,
  alt double precision,
  kind text NOT NULL DEFAULT 'own',
  push_token text NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  push_enabled boolean NOT NULL DEFAULT true,
  temperature double precision,
  dew_point double precision,
  humidity double precision,
  pressure double precision,
  rain_rate double precision,
  rain_daily double precision,
  wind_speed double precision,
  wind_gust double precision,
  wind_gust_daily double precision,
  wind_dir double precision,
  measured_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.stations TO service_role;
ALTER TABLE public.stations ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id uuid NOT NULL REFERENCES public.stations(id) ON DELETE CASCADE,
  measured_at timestamptz NOT NULL,
  temperature double precision,
  dew_point double precision,
  humidity double precision,
  pressure double precision,
  rain_rate double precision,
  rain_inc double precision,
  wind_speed double precision,
  wind_gust double precision,
  wind_dir double precision,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (station_id, measured_at)
);
CREATE INDEX readings_station_time_idx ON public.readings (station_id, measured_at DESC);
CREATE INDEX readings_time_idx ON public.readings (measured_at);
GRANT ALL ON public.readings TO service_role;
ALTER TABLE public.readings ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.readings_hourly (
  station_id uuid NOT NULL REFERENCES public.stations(id) ON DELETE CASCADE,
  hour_start timestamptz NOT NULL,
  temp_avg double precision,
  temp_min double precision,
  temp_max double precision,
  dew_point_avg double precision,
  humidity_avg double precision,
  pressure_avg double precision,
  wind_avg double precision,
  wind_max_gust double precision,
  wind_dir_avg double precision,
  rain_sum double precision,
  PRIMARY KEY (station_id, hour_start)
);
CREATE INDEX readings_hourly_time_idx ON public.readings_hourly (hour_start);
GRANT ALL ON public.readings_hourly TO service_role;
ALTER TABLE public.readings_hourly ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.readings_daily (
  station_id uuid NOT NULL REFERENCES public.stations(id) ON DELETE CASCADE,
  day date NOT NULL,
  temp_avg double precision,
  temp_min double precision,
  temp_min_at timestamptz,
  temp_max double precision,
  temp_max_at timestamptz,
  dew_point_avg double precision,
  humidity_avg double precision,
  pressure_avg double precision,
  wind_avg double precision,
  wind_max_gust double precision,
  wind_max_gust_at timestamptz,
  wind_dir_avg double precision,
  rain_sum double precision,
  PRIMARY KEY (station_id, day)
);
CREATE INDEX readings_daily_day_idx ON public.readings_daily (day);
GRANT ALL ON public.readings_daily TO service_role;
ALTER TABLE public.readings_daily ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.rain_daily_overrides (
  station_id uuid NOT NULL REFERENCES public.stations(id) ON DELETE CASCADE,
  day date NOT NULL,
  rain_sum double precision NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (station_id, day)
);
GRANT ALL ON public.rain_daily_overrides TO service_role;
ALTER TABLE public.rain_daily_overrides ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.stations_touch_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;
CREATE TRIGGER stations_touch BEFORE UPDATE ON public.stations
  FOR EACH ROW EXECUTE FUNCTION public.stations_touch_updated_at();

CREATE OR REPLACE FUNCTION public.aggregate_hourly(_since timestamptz DEFAULT now() - interval '48 hours')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.readings_hourly AS rh (
    station_id, hour_start, temp_avg, temp_min, temp_max,
    dew_point_avg, humidity_avg, pressure_avg, wind_avg, wind_max_gust, wind_dir_avg, rain_sum
  )
  SELECT station_id, date_trunc('hour', measured_at),
    avg(temperature), min(temperature), max(temperature),
    avg(dew_point), avg(humidity), avg(pressure), avg(wind_speed), max(wind_gust),
    degrees(atan2(avg(sin(radians(wind_dir))), avg(cos(radians(wind_dir))))),
    sum(coalesce(rain_inc, 0))
  FROM public.readings
  WHERE measured_at >= _since
  GROUP BY station_id, date_trunc('hour', measured_at)
  ON CONFLICT (station_id, hour_start) DO UPDATE SET
    temp_avg = EXCLUDED.temp_avg, temp_min = EXCLUDED.temp_min, temp_max = EXCLUDED.temp_max,
    dew_point_avg = EXCLUDED.dew_point_avg, humidity_avg = EXCLUDED.humidity_avg,
    pressure_avg = EXCLUDED.pressure_avg, wind_avg = EXCLUDED.wind_avg,
    wind_max_gust = EXCLUDED.wind_max_gust, wind_dir_avg = EXCLUDED.wind_dir_avg,
    rain_sum = EXCLUDED.rain_sum;
END; $$;

CREATE OR REPLACE FUNCTION public.aggregate_daily(_since timestamptz DEFAULT now() - interval '7 days')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  WITH base AS (
    SELECT station_id, (measured_at AT TIME ZONE 'Europe/Zurich')::date AS day,
      measured_at, temperature, dew_point, humidity, pressure, wind_speed, wind_gust, wind_dir, rain_inc
    FROM public.readings WHERE measured_at >= _since
  ),
  agg AS (
    SELECT station_id, day,
      avg(temperature) AS temp_avg, min(temperature) AS temp_min, max(temperature) AS temp_max,
      avg(dew_point) AS dew_point_avg, avg(humidity) AS humidity_avg, avg(pressure) AS pressure_avg,
      avg(wind_speed) AS wind_avg, max(wind_gust) AS wind_max_gust,
      degrees(atan2(avg(sin(radians(wind_dir))), avg(cos(radians(wind_dir))))) AS wind_dir_avg,
      sum(coalesce(rain_inc, 0)) AS rain_sum
    FROM base GROUP BY station_id, day
  ),
  min_ts AS (
    SELECT DISTINCT ON (station_id, day) station_id, day, measured_at AS temp_min_at
    FROM base WHERE temperature IS NOT NULL ORDER BY station_id, day, temperature ASC, measured_at ASC
  ),
  max_ts AS (
    SELECT DISTINCT ON (station_id, day) station_id, day, measured_at AS temp_max_at
    FROM base WHERE temperature IS NOT NULL ORDER BY station_id, day, temperature DESC, measured_at ASC
  ),
  gust_ts AS (
    SELECT DISTINCT ON (station_id, day) station_id, day, measured_at AS gust_at
    FROM base WHERE wind_gust IS NOT NULL ORDER BY station_id, day, wind_gust DESC, measured_at ASC
  )
  INSERT INTO public.readings_daily AS rd (
    station_id, day, temp_avg, temp_min, temp_min_at, temp_max, temp_max_at,
    dew_point_avg, humidity_avg, pressure_avg, wind_avg, wind_max_gust, wind_max_gust_at, wind_dir_avg, rain_sum
  )
  SELECT agg.station_id, agg.day, agg.temp_avg, agg.temp_min, min_ts.temp_min_at, agg.temp_max, max_ts.temp_max_at,
    agg.dew_point_avg, agg.humidity_avg, agg.pressure_avg, agg.wind_avg, agg.wind_max_gust, gust_ts.gust_at,
    agg.wind_dir_avg, agg.rain_sum
  FROM agg
  LEFT JOIN min_ts USING (station_id, day)
  LEFT JOIN max_ts USING (station_id, day)
  LEFT JOIN gust_ts USING (station_id, day)
  ON CONFLICT (station_id, day) DO UPDATE SET
    temp_avg = EXCLUDED.temp_avg, temp_min = EXCLUDED.temp_min, temp_min_at = EXCLUDED.temp_min_at,
    temp_max = EXCLUDED.temp_max, temp_max_at = EXCLUDED.temp_max_at,
    dew_point_avg = EXCLUDED.dew_point_avg, humidity_avg = EXCLUDED.humidity_avg,
    pressure_avg = EXCLUDED.pressure_avg, wind_avg = EXCLUDED.wind_avg,
    wind_max_gust = EXCLUDED.wind_max_gust, wind_max_gust_at = EXCLUDED.wind_max_gust_at,
    wind_dir_avg = EXCLUDED.wind_dir_avg, rain_sum = EXCLUDED.rain_sum;
END; $$;

-- Stand des Abgleichs: jüngste vorhandene Zeile je Tabelle.
CREATE OR REPLACE FUNCTION public.station_mirror_cursors()
RETURNS TABLE (readings_at timestamptz, hourly_at timestamptz, daily_day date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (SELECT max(measured_at) FROM public.readings),
         (SELECT max(hour_start) FROM public.readings_hourly),
         (SELECT max(day) FROM public.readings_daily);
$$;

-- Aktuelle Werte je Station aus dem jüngsten 10-Minuten-Wert nachführen; nie einen neueren Direktempfang überschreiben.
CREATE OR REPLACE FUNCTION public.refresh_station_current()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  WITH latest AS (
    SELECT DISTINCT ON (station_id) *
    FROM public.readings
    WHERE measured_at >= now() - interval '2 days'
    ORDER BY station_id, measured_at DESC
  ),
  today AS (
    SELECT station_id, sum(coalesce(rain_inc, 0)) AS rain_daily, max(wind_gust) AS gust_daily
    FROM public.readings
    WHERE (measured_at AT TIME ZONE 'Europe/Zurich')::date = (now() AT TIME ZONE 'Europe/Zurich')::date
    GROUP BY station_id
  )
  UPDATE public.stations s SET
    temperature = coalesce(l.temperature, s.temperature),
    dew_point = coalesce(l.dew_point, s.dew_point),
    humidity = coalesce(l.humidity, s.humidity),
    pressure = coalesce(l.pressure, s.pressure),
    rain_rate = coalesce(l.rain_rate, s.rain_rate),
    wind_speed = coalesce(l.wind_speed, s.wind_speed),
    wind_gust = coalesce(l.wind_gust, s.wind_gust),
    wind_dir = coalesce(l.wind_dir, s.wind_dir),
    rain_daily = t.rain_daily,
    wind_gust_daily = t.gust_daily,
    measured_at = l.measured_at
  FROM latest l
  LEFT JOIN today t ON t.station_id = l.station_id
  WHERE s.id = l.station_id AND (s.measured_at IS NULL OR s.measured_at < l.measured_at);
END; $$;

REVOKE ALL ON FUNCTION public.aggregate_hourly(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.aggregate_daily(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.station_mirror_cursors() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.refresh_station_current() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aggregate_hourly(timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.aggregate_daily(timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.station_mirror_cursors() TO service_role;
GRANT EXECUTE ON FUNCTION public.refresh_station_current() TO service_role;

INSERT INTO public.stations (id, name, lat, lon, alt, kind) VALUES
  ('69a6f29c-6603-43fe-90a7-c92796183531', 'Amriswil', 47.5531, 9.3204, 437, 'own'),
  ('ba4b631b-cf76-4b79-8f0d-4f9a334e02a4', 'Uttwil', 47.578, 9.3504, 405, 'own'),
  ('6a6d8137-9ce5-4292-a2a8-1c89c0d70be7', 'Horn', 47.492, 9.4524, 400, 'own'),
  ('03528d1a-939b-4410-9155-9f44c1ea8a8d', 'Landschlacht', 47.6263, 9.2474, 405, 'own'),
  ('08a9336c-79c7-4b31-9fad-8db3feb2ad84', 'Egnach', 47.5326, 9.3815, 420, 'own'),
  ('49335a93-c655-4459-a1be-45a7cedad550', 'Opfershofen', 47.5592, 9.1733, 520, 'own'),
  ('2f0d7491-788a-494c-a03c-0b4fc96460e5', 'Roggwil', 47.5076, 9.3806, 440, 'own'),
  ('11111111-1111-4111-8111-111111111111', 'Güttingen', 47.6019, 9.2789, 440, 'meteoswiss'),
  ('22222222-2222-4222-8222-222222222222', 'Sitterdorf-Bischofszell', 47.5104, 9.2607, 506, 'meteoswiss');