DROP POLICY IF EXISTS "Oeffentliche Seiteninhalte sind lesbar" ON public.site_content;
CREATE POLICY "Oeffentliche Seiteninhalte sind lesbar"
ON public.site_content
FOR SELECT
TO anon, authenticated
USING (key IN ('webcams', 'kontakt', 'impressum', 'post'));