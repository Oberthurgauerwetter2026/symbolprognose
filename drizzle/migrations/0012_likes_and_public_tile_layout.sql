CREATE TABLE public.likes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type text NOT NULL CHECK (target_type IN ('gallery', 'ticker')),
  target_id uuid NOT NULL,
  visitor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (target_type, target_id, visitor_id)
);
CREATE INDEX likes_created_at_idx ON public.likes (created_at);
CREATE INDEX likes_visitor_idx ON public.likes (visitor_id, target_type);
GRANT ALL ON public.likes TO service_role;
ALTER TABLE public.likes ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.likes IS 'Likes der Besucher; bewusst ohne Zugriffsregeln: nur Servercode (Dienstschluessel) liest und schreibt.';

CREATE FUNCTION public.like_counts(p_type text)
RETURNS TABLE (target_id uuid, likes bigint)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT l.target_id, count(*) FROM public.likes l WHERE l.target_type = p_type GROUP BY l.target_id
$$;
REVOKE ALL ON FUNCTION public.like_counts(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.like_counts(text) TO service_role;

ALTER POLICY "Oeffentliche Seiteninhalte sind lesbar" ON public.site_content
  USING (key = ANY (ARRAY['webcams'::text, 'kontakt'::text, 'impressum'::text, 'post'::text, 'kacheln'::text]));