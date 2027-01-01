# JustCup project notes

- Deployment target is the existing Vercel project using TanStack Start + Nitro. Do not reintroduce the Lovable Vite wrapper or Cloudflare preset.
- Video rendering is browser-side (`src/lib/studio/render.ts`, canvas + mediabunny/WebCodecs); do not move encoding into a Vercel Function.
- `render.ts` and `audio.ts` are browser-only. Load them dynamically from event handlers so SSR never evaluates browser APIs.
- Subtitles are transcribed by Groq on the server. The browser uploads normalized 16 kHz mono WAV directly to private Vercel Blob using a short-lived signed upload URL; send only the storage path to the Vercel Function.
- Finished MP4 files are uploaded directly to the same private Blob store before Telegram delivery. Never proxy large media through Vercel Function request or response bodies.
- Neon Postgres stores `daily_usage`; its schema is `drizzle/migrations/0000_create_daily_usage.sql`. The app creates the tables on first use and imports legacy Supabase usage once in Production when the old server-only credentials are present.
- Temporary Blob objects must be deleted after processing and carry a one-day TTL as a cleanup backstop.
- Daily limits are enforced on the server in `transcribeWithGroq`; browser checks are display-only and fail closed if the database is unavailable.
- Admin access uses a signed, encrypted session cookie after checking `ADMIN_PASSWORD`, or a Face ID / Touch ID (WebAuthn) passkey registered from the admin panel.
- Telegram Mini App users are identified by `verifyInitData`; never trust a chat ID sent by the browser.
- Telegram webhook setup requires `PUBLIC_APP_URL` to be the deployed HTTPS URL and `TELEGRAM_BOT_TOKEN` to be server-only.
- Never put `DATABASE_URL`, `BLOB_READ_WRITE_TOKEN`, `GROQ_API_KEY`, `TELEGRAM_BOT_TOKEN`, `SESSION_SECRET`, or `ADMIN_PASSWORD` in a `VITE_` variable or source code.
