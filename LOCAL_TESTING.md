# JustCup local and Preview verification

## Before testing

1. Use a separate Telegram test bot.
2. Use the exact HTTPS Vercel Preview URL as `PUBLIC_APP_URL`.
3. Keep all secrets server-side; never prefix secrets with `VITE_`.
4. Connect a Neon database and set `DATABASE_URL`; the app creates `daily_usage` automatically, or you can apply `drizzle/migrations/0000_create_daily_usage.sql` in the Neon SQL Editor.
5. Connect a private Vercel Blob store to the Vercel project. Vercel supplies its OIDC credentials and `BLOB_STORE_ID` automatically.
6. In Production, the first database request automatically imports existing `daily_usage` rows from Supabase when the legacy server-only variables are present; see `DEPLOYMENT_CHECKLIST.md`.

## Environment

Copy `.env.example` to `.env.local` and add the Neon, Blob, Groq, and BotFather values. On Vercel, use the connected Neon and Blob integrations rather than copying local values.

Required server variables: `DATABASE_URL`, `GROQ_API_KEY`, `TELEGRAM_BOT_TOKEN`, `SESSION_SECRET`, `ADMIN_PASSWORD`, and `PUBLIC_APP_URL`. Local Blob access also needs `BLOB_READ_WRITE_TOKEN` unless Vercel OIDC credentials are available.

## Commands

```sh
bun install
bun run test
bun run lint
bunx tsc --noEmit
bun run build
```

## Manual smoke test

1. Open `/` and confirm the studio loads and the daily usage badge is accurate.
2. Upload a short MP3; confirm the browser uploads its normalized WAV directly to private Blob, Groq returns timed words, and the MP4 renders.
3. Download the MP4 and original audio.
4. Open `/admin`, sign in, and confirm the seven-day overview loads.
5. Click **Telegram botni sozlash**.
6. Send `/start` and a small MP3 to the test bot, then open the Mini App button.
7. Confirm the Telegram media is staged in Blob, loaded by the browser using a short-lived signed URL, transcribed, rendered, and returned to the same chat.
8. Confirm temporary Blob objects are deleted after processing.
9. Test `/help`, `/video`, `/kanal`, and `/aloqa`.

Do not switch the production domain or bot until build, tests, lint, typecheck, and the live smoke test all pass.
