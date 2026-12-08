CREATE POLICY "White Christmas settings are publicly readable"
ON public.site_content
FOR SELECT
TO anon, authenticated
USING (key = 'weihnachten');