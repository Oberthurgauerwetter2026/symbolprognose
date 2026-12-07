ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS min_level integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS hazards text[];
ALTER TABLE public.push_subscriptions
  ADD CONSTRAINT push_subscriptions_min_level_check CHECK (min_level BETWEEN 1 AND 3);