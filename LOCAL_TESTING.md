# JustCup local and Preview verification

## Before testing

1. Use a separate Telegram test bot.
2. Use the exact HTTPS Vercel Preview URL as `PUBLIC_APP_URL`.
3. Keep all secrets server-side; never prefix secrets with `VITE_`.
4. Apply `supabase/migrations/20261204000000_justcup_temp_bucket.sql` to create the private `justcup-temp` Storage bucket.
5. Ensure `daily_usage` and `bump_daily_usage(p_key, p_day)` exist; see `drizzle/migrations/0000_create_daily_usage.sql`.
6. Use a separate test Supabase project if Preview should not share usage counters or temporary media with production.

## Environment

Copy `.env.example` to `.env.local` and fill it with values from the test Supabase project, Groq, and BotFather. `.env.local` is ignored by Git.

Required server variables: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GROQ_API_KEY`, `TELEGRAM_BOT_TOKEN`, `SESSION_SECRET`, `ADMIN_PASSWORD`, `PUBLIC_APP_URL`.

Required browser variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`. The publishable key is public by design; the service-role key is secret and server-only.

## Commands

```sh
bun install --frozen-lockfile
bun run test
bun run lint
bunx tsc --noEmit
bun run build
```

## Manual smoke test

1. Open `/` and confirm the studio loads.
2. Upload a short MP3; confirm the browser uploads its normalized WAV to the private Supabase Storage bucket, Groq returns timed words, and the MP4 renders.
3. Download the MP4 and original audio.
4. Open `/admin`, sign in, and confirm the seven-day overview loads.
5. Click **Telegram botni sozlash**.
6. Send `/start` and a small MP3 to the test bot, then open the Mini App button.
7. Confirm the Telegram media is staged in Supabase Storage, loaded by the browser using a short-lived signed URL, transcribed, rendered, and returned to the same chat.
8. Confirm the uploaded temporary audio/video objects are deleted after processing.
9. Test `/help`, `/video`, `/kanal`, and `/aloqa`.

A syntax-only scan is not a production build. Do not switch the production domain or bot until build, tests, lint, typecheck, and the live smoke test all pass.
