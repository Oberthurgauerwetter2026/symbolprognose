ALTER TABLE public.warnings ADD COLUMN IF NOT EXISTS test boolean NOT NULL DEFAULT false;

DROP POLICY IF EXISTS "Aktive Warnungen sind oeffentlich lesbar" ON public.warnings;
CREATE POLICY "Aktive Warnungen sind oeffentlich lesbar"
  ON public.warnings FOR SELECT TO anon, authenticated
  USING (active = true AND valid_to > now() AND test = false);

DROP POLICY IF EXISTS "Regionen aktiver Warnungen sind oeffentlich lesbar" ON public.warning_regions;
CREATE POLICY "Regionen aktiver Warnungen sind oeffentlich lesbar"
  ON public.warning_regions FOR SELECT TO anon, authenticated
  USING (EXISTS (
    SELECT 1 FROM public.warnings w
    WHERE w.id = warning_regions.warning_id AND w.active = true AND w.valid_to > now() AND w.test = false
  ));