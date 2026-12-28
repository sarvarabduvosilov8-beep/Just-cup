CREATE TABLE IF NOT EXISTS public.studio_projects (
  id uuid PRIMARY KEY,
  owner_key text NOT NULL,
  title text NOT NULL,
  source_file_name text NOT NULL,
  audio_path text NOT NULL,
  background_path text,
  background_kind text,
  background_file_name text,
  lines jsonb NOT NULL,
  settings jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (background_path IS NULL AND background_kind IS NULL AND background_file_name IS NULL)
    OR
    (background_path IS NOT NULL AND background_kind IS NOT NULL AND background_kind IN ('image', 'video') AND background_file_name IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS studio_projects_owner_updated_idx
  ON public.studio_projects (owner_key, updated_at DESC);
