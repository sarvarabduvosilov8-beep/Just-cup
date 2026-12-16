-- Private temporary media bucket. Files are uploaded directly from the browser
-- using one-time signed upload URLs, then deleted by trusted server functions.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'justcup-temp',
  'justcup-temp',
  false,
  52428800,
  array['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/opus', 'video/mp4', 'video/quicktime', 'video/webm', 'application/octet-stream']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
