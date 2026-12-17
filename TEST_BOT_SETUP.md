# JustCup — test bot setup

Keep the current public site and production bot unchanged. Connect a separate test bot only to a Vercel Preview deployment.

## 1. Create the test bot

1. Open [@BotFather](https://t.me/BotFather).
2. Send `/newbot`, choose a display name and a unique username ending in `bot`.
3. Keep the token private. Add it only as `TELEGRAM_BOT_TOKEN` in Vercel Preview Environment Variables.
4. After the Preview deployment has an HTTPS URL, set the test bot's domain to that hostname if Telegram requests it for the Mini App.

## 2. Preview environment

Set the following in Vercel Preview:

- `TELEGRAM_BOT_TOKEN` — test bot token only.
- `GROQ_API_KEY` — Groq transcription key.
- `SESSION_SECRET` — unique random Preview value.
- `ADMIN_PASSWORD` — Preview-only admin password.
- `PUBLIC_APP_URL` — exact HTTPS Preview URL.
- `DATABASE_URL` — Preview Neon database/branch connection.
- A private Vercel Blob store connected to the project; Vercel supplies its OIDC variables.

Do not use the production Telegram bot token in Preview. Production imports `daily_usage` once from Supabase automatically; keep its server-only variables until Vercel logs confirm completion.

## 3. Test

1. Open `/admin` on the Preview URL and sign in.
2. Press **Telegram botni sozlash**.
3. Send `/start` to the test bot.
4. Send a small MP3 as audio and again as a document.
5. Open the Mini App button; confirm the file downloads, Groq transcribes it, and the browser renders the MP4.
6. Confirm the MP4 is sent back to the same test chat.
7. Check `/help`, `/video`, `/kanal`, and `/aloqa`.

The bot token must never be pasted into this chat, screenshots, or GitHub. A Telegram bot has one active webhook, so never set the production bot token to a Preview URL.
