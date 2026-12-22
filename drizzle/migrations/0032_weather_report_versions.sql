CREATE TABLE public.weather_report_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content jsonb NOT NULL,
  published_at timestamptz NOT NULL UNIQUE,
  archived_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
GRANT ALL ON public.weather_report_versions TO service_role;
REVOKE ALL ON public.weather_report_versions FROM anon, authenticated;
ALTER TABLE public.weather_report_versions ENABLE ROW LEVEL SECURITY;
CREATE INDEX weather_report_versions_order_idx ON public.weather_report_versions (archived_at DESC, id DESC);

INSERT INTO public.weather_report_versions (content, published_at)
SELECT jsonb_build_object('title',title,'situation',situation,'forecast_title',forecast_title,'forecast',forecast,'outlook_title',outlook_title,'days',days,'trend',trend), published_at
FROM public.weather_reports WHERE id = 'current';

CREATE FUNCTION public.archive_weather_report() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NEW.id <> 'current' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    INSERT INTO public.weather_report_versions (content,published_at)
    VALUES (jsonb_build_object('title',OLD.title,'situation',OLD.situation,'forecast_title',OLD.forecast_title,'forecast',OLD.forecast,'outlook_title',OLD.outlook_title,'days',OLD.days,'trend',OLD.trend),OLD.published_at)
    ON CONFLICT (published_at) DO NOTHING;
  END IF;
  INSERT INTO public.weather_report_versions (content,published_at)
  VALUES (jsonb_build_object('title',NEW.title,'situation',NEW.situation,'forecast_title',NEW.forecast_title,'forecast',NEW.forecast,'outlook_title',NEW.outlook_title,'days',NEW.days,'trend',NEW.trend),NEW.published_at)
  ON CONFLICT (published_at) DO NOTHING;
  DELETE FROM public.weather_report_versions WHERE id IN (
    SELECT id FROM public.weather_report_versions ORDER BY archived_at DESC,id DESC OFFSET 4
  );
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.archive_weather_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.archive_weather_report() TO service_role;
CREATE TRIGGER weather_report_archive AFTER INSERT OR UPDATE ON public.weather_reports
FOR EACH ROW EXECUTE FUNCTION public.archive_weather_report();