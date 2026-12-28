CREATE TABLE IF NOT EXISTS public.studio_text_videos (
  id uuid PRIMARY KEY,
  owner_key text NOT NULL,
  title text NOT NULL,
  render_path text NOT NULL,
  render_file_name text NOT NULL,
  render_size integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS studio_text_videos_owner_updated_idx
  ON public.studio_text_videos (owner_key, updated_at DESC);
