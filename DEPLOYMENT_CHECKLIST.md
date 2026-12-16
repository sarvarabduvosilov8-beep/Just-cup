# JustCup — Vercel deployment checklist

The website and server functions run on Vercel. The existing Supabase project remains the database/authentication and temporary media-storage backend because the app uses its `daily_usage` table, `bump_daily_usage` RPC, and Supabase Storage. Vercel hosting does not automatically replace or migrate those services.

## 1. Vercel project

1. Import the GitHub repository into Vercel as a **new project**. Do not overwrite the existing Lovable deployment.
2. Framework preset: **TanStack Start** (also declared in `vercel.json`).
3. Use the repository root as the Root Directory.
4. Let Vercel detect the build command; the project build script is `vite build`.
5. Use Node.js 22 or newer.

## 2. Supabase setup

Use the Supabase project already connected to this app, or a separate test Supabase project for staging.

1. Apply `supabase/migrations/20261204000000_justcup_temp_bucket.sql` in the Supabase SQL Editor. It creates the private `justcup-temp` bucket with a 50 MB file limit.
2. Ensure the existing `daily_usage` table and `bump_daily_usage(p_key, p_day)` RPC are present. See `drizzle/migrations/0000_create_daily_usage.sql` for the required schema.
3. Copy the project URL, publishable/anon key, and service-role key from Supabase project settings.

## 3. Vercel Environment Variables

Add these in **Vercel → Project → Settings → Environment Variables**. Set them for Preview and Production as appropriate.

| Variable | Type | Purpose |
|---|---|---|
| `VITE_SUPABASE_URL` | Public | Supabase URL used by the browser |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Public | Supabase publishable/anon key used by the browser |
| `SUPABASE_URL` | Server | Same Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Server | Same publishable/anon key for server auth validation |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret | Server-only database and private Storage access; never use a `VITE_` prefix |
| `GROQ_API_KEY` | Secret | Whisper transcription |
| `TELEGRAM_BOT_TOKEN` | Secret | Use the separate test bot token for Preview deployments |
| `SESSION_SECRET` | Secret | Long random value used to sign admin sessions |
| `ADMIN_PASSWORD` | Secret | Admin panel password |
| `PUBLIC_APP_URL` | Public URL | Exact deployed HTTPS origin, e.g. `https://your-preview.vercel.app` |

Never commit real values to GitHub. `.env.example` contains placeholders only.

## 4. Telegram test bot

1. Deploy a Preview version first and copy its HTTPS URL.
2. Set `PUBLIC_APP_URL` to that exact HTTPS URL and redeploy the Preview deployment.
3. Set the test bot token as `TELEGRAM_BOT_TOKEN` in Preview only.
4. Open `/admin`, sign in, and press **Telegram botni sozlash**.
5. Send `/start` and a small audio file to the test bot.
6. Open the Mini App button and verify transcription, rendering, and MP4 delivery.

A Telegram bot can have only one active webhook URL. Never configure the production bot token against a Preview deployment.

## 5. Vercel large-media handling

Vercel Function request/response bodies have a 4.5 MB limit by default. This project now sends audio and finished MP4 files directly to the private Supabase Storage bucket using one-use signed upload URLs; only small file-path metadata is sent through Vercel Functions. Telegram-originated media is also staged in Storage and downloaded directly from its signed URL, avoiding large Vercel function responses.

## 6. Verify before production

Run locally (after installing dependencies):

```sh
bun install --frozen-lockfile
bun run test
bun run lint
bunx tsc --noEmit
bun run build
```

Then complete the manual Telegram test in `TEST_BOT_SETUP.md`. Do not switch the production bot or domain until all checks pass.
