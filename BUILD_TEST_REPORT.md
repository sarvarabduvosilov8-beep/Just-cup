# JustCup backend migration — verification status

## Changes in this migration

- Replaced Supabase usage queries and RPC calls with Neon Postgres queries using the serverless Neon driver.
- Replaced Supabase Storage with private Vercel Blob, short-lived signed uploads/downloads, and automatic TTL cleanup.
- Removed the unused Supabase Auth client and its browser token middleware; CSRF protection and the existing admin session remain in place.
- Added a fail-closed database status so a missing `DATABASE_URL` no longer appears as a misleading `0/3` quota.
- Updated setup notes for Vercel, Neon, Blob, and preserving existing `daily_usage` rows.

## Verification

- Source build, TypeScript, lint, tests, and runtime media-library flows have not yet been verified from this workspace.
- The existing private `justcup-blob` store is active and connected to the JustCup Vercel project for Preview and Production; its Vercel-managed Blob environment variables are present. Signed saved-project upload, read, and delete still need a runtime smoke test.
- Neon `DATABASE_URL` is configured for Preview and Production. Confirm the existing Supabase `daily_usage` history import before removing the old Supabase environment variables.

Do not switch the production deployment or Telegram bot until the Preview build and manual smoke tests pass.
