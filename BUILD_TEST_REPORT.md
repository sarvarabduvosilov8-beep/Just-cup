# JustCup backend migration — verification status

## Changes in this migration

- Replaced Supabase usage queries and RPC calls with Neon Postgres queries using the serverless Neon driver.
- Replaced Supabase Storage with private Vercel Blob, short-lived signed uploads/downloads, and automatic TTL cleanup.
- Removed the unused Supabase Auth client and its browser token middleware; CSRF protection and the existing admin session remain in place.
- Added a fail-closed database status so a missing `DATABASE_URL` no longer appears as a misleading `0/3` quota.
- Updated setup notes for Vercel, Neon, Blob, and preserving existing `daily_usage` rows.

## Verification

- Source build, TypeScript, lint, tests, and live Neon/Blob integrations have not yet been run in this workspace.
- Neon and the private Blob store must be connected to the existing Vercel project before the migrated deployment can use them.
- The existing Supabase `daily_usage` history must be copied to Neon using the SQL steps in `DEPLOYMENT_CHECKLIST.md` before removing the old Supabase environment variables.

Do not switch the production deployment or Telegram bot until the Preview build and manual smoke tests pass.
