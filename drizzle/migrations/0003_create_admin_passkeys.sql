CREATE TABLE IF NOT EXISTS public.admin_passkeys (
  id uuid PRIMARY KEY,
  credential_id text NOT NULL UNIQUE,
  public_key text NOT NULL,
  counter integer NOT NULL DEFAULT 0,
  transports jsonb NOT NULL DEFAULT '[]'::jsonb,
  device_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);

CREATE INDEX IF NOT EXISTS admin_passkeys_created_at_idx
  ON public.admin_passkeys (created_at DESC);
