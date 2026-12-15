ALTER TABLE public.knowledge_articles ADD COLUMN created_at timestamptz;
UPDATE public.knowledge_articles SET created_at = published_at WHERE created_at IS NULL;
ALTER TABLE public.knowledge_articles ALTER COLUMN created_at SET DEFAULT now();
CREATE INDEX knowledge_articles_created_sort ON public.knowledge_articles(kind, created_at DESC, id);
CREATE POLICY "Article sorting is publicly readable" ON public.site_content FOR SELECT TO anon, authenticated USING (key IN ('article-order-news','article-order-wissen'));
CREATE OR REPLACE FUNCTION public.save_article_order(p_kind text, p_mode text, p_ids uuid[]) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
 IF p_kind NOT IN ('news','wissen') OR p_mode NOT IN ('published_desc','published_asc','created_desc','created_asc','manual') THEN RAISE EXCEPTION 'Invalid order'; END IF;
 IF p_mode = 'manual' THEN
  LOCK TABLE public.knowledge_articles IN SHARE ROW EXCLUSIVE MODE;
  IF cardinality(p_ids) > 1000 OR cardinality(p_ids) <> (SELECT count(DISTINCT x) FROM unnest(p_ids) x) OR EXISTS (SELECT id FROM public.knowledge_articles WHERE kind=p_kind EXCEPT SELECT unnest(p_ids)) OR EXISTS (SELECT unnest(p_ids) EXCEPT SELECT id FROM public.knowledge_articles WHERE kind=p_kind) THEN RAISE EXCEPTION 'Article list changed; reload'; END IF;
  UPDATE public.knowledge_articles a SET sort_order = s.pos::integer FROM unnest(p_ids) WITH ORDINALITY s(id,pos) WHERE a.id=s.id AND a.kind=p_kind;
 END IF;
 INSERT INTO public.site_content(key,content,updated_at) VALUES ('article-order-' || p_kind,jsonb_build_object('mode',p_mode),now()) ON CONFLICT (key) DO UPDATE SET content=EXCLUDED.content,updated_at=EXCLUDED.updated_at;
END $$;
REVOKE ALL ON FUNCTION public.save_article_order(text,text,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_article_order(text,text,uuid[]) TO service_role;