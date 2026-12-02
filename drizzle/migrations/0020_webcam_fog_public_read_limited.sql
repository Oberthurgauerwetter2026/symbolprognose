DROP POLICY "Public webcam weather observations" ON public.webcam_fog_observations;
REVOKE SELECT ON public.webcam_fog_observations FROM anon, authenticated;
GRANT SELECT (camera_key, name, lat, lon, image_time, checked_at, status, confidence, reason) ON public.webcam_fog_observations TO anon, authenticated;
CREATE POLICY "Recent webcam weather observations are public" ON public.webcam_fog_observations FOR SELECT TO anon, authenticated USING (checked_at > now() - interval '24 hours');