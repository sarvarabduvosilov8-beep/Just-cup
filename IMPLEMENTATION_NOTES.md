# JustCup — Vercel migration notes

## Deployment changes

- Replaced the Lovable Vite wrapper with TanStack Start + Nitro for Vercel Functions.
- Added `vercel.json` with the TanStack Start framework preset.
- Updated the custom server entry to use the universal fetch signature expected by Nitro.
- Set Node.js 22 as the minimum runtime.
- Removed the fixed Lovable app URL. Telegram setup now requires `PUBLIC_APP_URL` and HTTPS.

## Media handling changes

- Vercel Functions have a small request/response body limit, so browser uploads no longer send large WAV/MP4 bodies through server functions.
- Audio and MP4 uploads use one-use signed upload URLs to the private Supabase Storage bucket `justcup-temp`.
- Telegram-originated media is staged in the same bucket; the API returns a short-lived signed download URL rather than proxying the media body through Vercel.
- Temporary files are removed after transcription, Telegram delivery, or browser retrieval.
- Apply `supabase/migrations/20261204000000_justcup_temp_bucket.sql` before testing.

## Required Vercel variables

- Public build-time values: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`.
- Server values: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GROQ_API_KEY`, `TELEGRAM_BOT_TOKEN`, `SESSION_SECRET`, `ADMIN_PASSWORD`, `PUBLIC_APP_URL`.

See `DEPLOYMENT_CHECKLIST.md` for exact setup. Do not put secrets in GitHub or in `VITE_` variables.

## Verification status

Syntax scan passed, but dependency installation timed out in this environment. Full type-check, unit tests, lint, production build, and live API checks are still required. This is a Vercel-targeted candidate, not a verified release.
