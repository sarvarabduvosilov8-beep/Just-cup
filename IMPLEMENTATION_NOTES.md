# JustCup — backend migration notes

## Deployment

- Vercel remains the hosting platform; the existing project and domain are kept.
- The server uses Neon Postgres for daily usage counts, failed admin-login attempts, and seven-day statistics.
- Vercel Blob replaces Supabase Storage for private temporary audio and video files.
- The app no longer uses Supabase Auth; admin access is the existing signed, encrypted session cookie after checking `ADMIN_PASSWORD`.

## Media handling

- The browser uploads normalized WAV and finished MP4 files directly to private Blob using short-lived signed URLs. Large media never passes through a Vercel Function request body.
- Telegram-originated media is staged in private Blob; the API returns a short-lived signed download URL rather than proxying the media through the function response.
- Temporary files are deleted after transcription, Telegram delivery, or browser retrieval, with a one-day Blob TTL as a cleanup backstop.
- Neon stores the existing `daily_usage` columns. Apply `drizzle/migrations/0000_create_daily_usage.sql`; the app also creates the table on first use.

## Environment

- Server-only database variable: `DATABASE_URL`.
- Vercel Blob variables `BLOB_STORE_ID` and OIDC credentials are supplied when the private store is connected to the Vercel project. `BLOB_READ_WRITE_TOKEN` is optional for local development.
- Other server values: `GROQ_API_KEY`, `TELEGRAM_BOT_TOKEN`, `SESSION_SECRET`, `ADMIN_PASSWORD`, and `PUBLIC_APP_URL`.
- The first Production database request attempts a one-time import of `daily_usage` from Supabase. Import errors are logged but do not block Neon-backed usage; historical rows remain unavailable until migrated. Keep `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` until import is confirmed or the legacy project is deemed unrecoverable; manual SQL fallback is documented in `DEPLOYMENT_CHECKLIST.md`.

Never put `DATABASE_URL`, `BLOB_READ_WRITE_TOKEN`, `GROQ_API_KEY`, `TELEGRAM_BOT_TOKEN`, `SESSION_SECRET`, or `ADMIN_PASSWORD` in a `VITE_` variable or source code.
