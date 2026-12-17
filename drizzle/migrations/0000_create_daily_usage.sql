CREATE TABLE IF NOT EXISTS public.daily_usage (
  visitor_key text NOT NULL,
  day date NOT NULL,
  count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visitor_key, day)
);

CREATE TABLE IF NOT EXISTS public.justcup_migrations (
  migration_key text PRIMARY KEY,
  completed_at timestamptz NOT NULL DEFAULT now()
);
