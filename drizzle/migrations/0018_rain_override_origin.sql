ALTER TABLE public.rain_daily_overrides ADD COLUMN origin text NOT NULL DEFAULT 'hub';
ALTER TABLE public.rain_daily_overrides ADD CONSTRAINT rain_daily_overrides_origin_check CHECK (origin IN ('hub', 'editor'));
COMMENT ON COLUMN public.rain_daily_overrides.origin IS 'hub = aus dem Weather Hub übernommen, editor = in der Redaktion dieser Webseite erfasst';