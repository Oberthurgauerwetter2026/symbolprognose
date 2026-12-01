CREATE TABLE public.visit_days (
  day date PRIMARY KEY,
  visits integer NOT NULL DEFAULT 0,
  views integer NOT NULL DEFAULT 0
);
GRANT ALL ON public.visit_days TO service_role;
ALTER TABLE public.visit_days ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.count_visit(p_day date, p_visit boolean)
RETURNS void
LANGUAGE sql
SET search_path = public
AS $$
  INSERT INTO public.visit_days (day, visits, views)
  VALUES (p_day, CASE WHEN p_visit THEN 1 ELSE 0 END, 1)
  ON CONFLICT (day) DO UPDATE
    SET visits = public.visit_days.visits + EXCLUDED.visits,
        views = public.visit_days.views + 1;
$$;
REVOKE ALL ON FUNCTION public.count_visit(date, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.count_visit(date, boolean) TO service_role;