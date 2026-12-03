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
    -- Compare the indexed timestamp directly; Swiss midnight also handles DST.
    WHERE measured_at >= (date_trunc('day', now() AT TIME ZONE 'Europe/Zurich') AT TIME ZONE 'Europe/Zurich')
      AND measured_at < ((date_trunc('day', now() AT TIME ZONE 'Europe/Zurich') + interval '1 day') AT TIME ZONE 'Europe/Zurich')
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