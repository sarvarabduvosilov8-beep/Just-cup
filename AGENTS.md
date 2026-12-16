# JustCup project notes

- Deployment target is Vercel using TanStack Start + Nitro. Do not reintroduce the Lovable Vite wrapper or Cloudflare preset.
- Video rendering is browser-side (`src/lib/studio/render.ts`, canvas + mediabunny/WebCodecs); do not move encoding into a Vercel Function.
- `render.ts` and `audio.ts` are browser-only. Load them dynamically from event handlers so SSR never evaluates browser APIs.
- Subtitles are transcribed by Groq on the server. The browser uploads normalized 16 kHz mono WAV directly to the private Supabase Storage bucket using a one-use signed upload URL; send only the storage path to the Vercel Function.
- Finished MP4 files are uploaded directly to the same private bucket before Telegram delivery. Never proxy large media through Vercel Function request or response bodies.
- The `justcup-temp` bucket is private. Temporary media must be deleted after processing. Its SQL setup is in `supabase/migrations/20261204000000_justcup_temp_bucket.sql`.
- The existing Supabase project remains required for the `daily_usage` table, `bump_daily_usage` RPC, auth token validation, and private temporary storage.
- Daily limits are enforced on the server in `transcribeWithGroq`; browser checks are display-only.
- Admin access uses a signed, encrypted session cookie after checking `ADMIN_PASSWORD`.
- Telegram Mini App users are identified by `verifyInitData`; never trust a chat ID sent by the browser.
- Telegram webhook setup requires `PUBLIC_APP_URL` to be the deployed HTTPS URL and `TELEGRAM_BOT_TOKEN` to be server-only.
- Never put `SUPABASE_SERVICE_ROLE_KEY`, `GROQ_API_KEY`, `TELEGRAM_BOT_TOKEN`, `SESSION_SECRET`, or `ADMIN_PASSWORD` in a `VITE_` variable or source code.
