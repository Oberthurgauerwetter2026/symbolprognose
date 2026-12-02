CREATE TABLE public.webcam_fog_observations (
 camera_key text PRIMARY KEY,
 name text NOT NULL,
 lat double precision NOT NULL,
 lon double precision NOT NULL,
 image_hash text NOT NULL,
 image_time timestamptz,
 checked_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL DEFAULT 'unknown' CHECK (status IN ('sunny','clear','fog','cloudy','unknown')),
 confidence double precision NOT NULL DEFAULT 0 CHECK (confidence >= 0 AND confidence <= 1),
 reason text NOT NULL DEFAULT ''
);
GRANT SELECT ON public.webcam_fog_observations TO anon, authenticated;
GRANT ALL ON public.webcam_fog_observations TO service_role;
ALTER TABLE public.webcam_fog_observations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public webcam weather observations" ON public.webcam_fog_observations FOR SELECT TO anon, authenticated USING (true);
CREATE TABLE public.webcam_fog_runner (
 id boolean PRIMARY KEY DEFAULT true CHECK (id),
 lease_until timestamptz NOT NULL DEFAULT 'epoch',
 paused boolean NOT NULL DEFAULT false,
 last_error text,
 last_run timestamptz
);
GRANT ALL ON public.webcam_fog_runner TO service_role;
ALTER TABLE public.webcam_fog_runner ENABLE ROW LEVEL SECURITY;
INSERT INTO public.webcam_fog_runner(id) VALUES (true);
CREATE FUNCTION public.claim_webcam_fog_run() RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 UPDATE public.webcam_fog_runner SET lease_until=now()+interval '8 minutes',last_run=now() WHERE id=true AND NOT paused AND lease_until < now();
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_webcam_fog_run() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_webcam_fog_run() TO service_role;