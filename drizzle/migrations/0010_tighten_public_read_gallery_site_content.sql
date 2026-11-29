DROP POLICY IF EXISTS "Seiteninhalte sind oeffentlich lesbar" ON public.site_content;
CREATE POLICY "Oeffentliche Seiteninhalte sind lesbar"
ON public.site_content
FOR SELECT
TO anon, authenticated
USING (key IN ('webcams', 'kontakt', 'impressum'));

DROP POLICY IF EXISTS "Galerie ist oeffentlich lesbar" ON public.gallery_items;
CREATE POLICY "Galerieeintraege mit Medien sind lesbar"
ON public.gallery_items
FOR SELECT
TO anon, authenticated
USING (image_url IS NOT NULL OR video_url IS NOT NULL);