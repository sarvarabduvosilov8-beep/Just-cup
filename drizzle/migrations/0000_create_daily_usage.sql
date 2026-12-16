CREATE TABLE public.daily_usage (
  visitor_key text NOT NULL,
  day date NOT NULL,
  count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visitor_key, day)
);
GRANT ALL ON public.daily_usage TO service_role;
ALTER TABLE public.daily_usage ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.bump_daily_usage(p_key text, p_day date)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.daily_usage (visitor_key, day, count)
  VALUES (p_key, p_day, 1)
  ON CONFLICT (visitor_key, day)
  DO UPDATE SET count = public.daily_usage.count + 1, updated_at = now()
  RETURNING count;
$$;
REVOKE EXECUTE ON FUNCTION public.bump_daily_usage(text, date) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bump_daily_usage(text, date) TO service_role;