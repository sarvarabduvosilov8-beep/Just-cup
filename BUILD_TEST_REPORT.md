# JustCup Vercel migration — verification status

Date: 2026-12-04

## Changes made

- Replaced the Lovable Vite wrapper (which selected Cloudflare as its default target) with the first-party TanStack Start + Nitro + React + Tailwind + tsconfig-paths plugin setup documented for Vercel.
- Added `vercel.json` with the TanStack Start framework preset.
- Kept the existing Supabase project integration because usage limits, admin statistics, auth validation, and private media staging depend on it. Vercel is the hosting platform, not a database replacement.
- Added a private `justcup-temp` Storage bucket migration.
- Changed audio and MP4 uploads to use one-use Supabase signed upload URLs so large files do not pass through Vercel Function request bodies.
- Changed Telegram media handoff to stage the Telegram download in private Storage and return a short-lived signed download URL, avoiding a large Vercel Function response body.
- Made `PUBLIC_APP_URL` mandatory for webhook setup and Mini App buttons; removed the old Lovable URL fallback.
- Added Vercel environment variable and test-bot instructions.

## Verification performed

- TypeScript/TSX syntax transpilation scan: 87 files scanned, 0 syntax diagnostics.
- `package.json` and `vercel.json` parsed successfully.
- Confirmed the ZIP source contains no real `.env` files or `node_modules`.

## Not yet verified

- Package installation was attempted in this environment but timed out while reaching the npm registry. The dependency cache is empty.
- `tsc --noEmit` was attempted but cannot start because dependencies/type packages are absent (`vite/client` and `vitest/globals`). `npm run build` / `bun run build`, unit tests, and lint have not run.
- No real Supabase Storage, Groq API, Telegram webhook, Mini App, or video-delivery request has been tested.

## Important setup requirements

- Apply `supabase/migrations/20261204000000_justcup_temp_bucket.sql` to the Supabase project.
- Configure all values from `.env.example` in Vercel; the browser-facing `VITE_` variables must contain only the Supabase URL and publishable key.
- Set `PUBLIC_APP_URL` to the exact HTTPS Vercel deployment URL.
- Use a separate test bot token in Vercel Preview.

This package is a Vercel-targeted code candidate, not a verified production release. Do not deploy to the production domain until the build and live integration tests pass.
