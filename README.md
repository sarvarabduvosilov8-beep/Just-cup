# JustCup — Neon Lyric Cursor

- Jonli sayt: https://justcup-vercel-fixedd.vercel.app/
- Telegram: https://t.me/abduvosilovs
- Instagram: https://instagram.com/justlsarvar


JustCup converts an audio or video upload into a vertical MP4 where detected lyrics animate in a code-editor style.

## Features in this repository

- Groq Whisper transcription with word timestamps.
- Browser-side audio decoding and video rendering.
- 720p, 1080p and 2K vertical MP4 export.
- 20 visual color themes.
- Three free exports per day, with an admin exemption.
- Admin overview with seven-day usage totals.
- Telegram bot commands, audio/document intake, Mini App handoff and MP4 delivery.
- Original audio download.
- Uzbek-first interface and social links.

## Stack

- TanStack Start + React + Vite + Nitro (Vercel deployment).
- Vercel hosts the website and server functions.
- Neon Postgres stores daily usage; private Vercel Blob stores temporary media. The old Supabase project is read once only to migrate existing usage history.
- Groq Whisper handles transcription.
- Telegram Bot API handles bot messages and video delivery.

## Local development

```sh
bun install
bun run dev
```

## Checks

```sh
bun run test
bun run lint
bunx tsc --noEmit
bun run build
```

## Deployment

Deploy through the existing Vercel project. Connect Neon Postgres and a private Vercel Blob store, preserve the existing `daily_usage` rows, and follow [DEPLOYMENT_CHECKLIST.md](./DEPLOYMENT_CHECKLIST.md). Use a separate Telegram test bot for Preview deployments; details are in [TEST_BOT_SETUP.md](./TEST_BOT_SETUP.md).

Secrets are not included in this repository. Use `.env.example` as the variable-name reference only.
