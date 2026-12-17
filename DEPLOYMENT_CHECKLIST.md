# JustCup — Vercel deployment checklist

JustCup runs on Vercel and uses Neon Postgres for daily usage counters and Vercel Blob for private temporary media. No Supabase client, database, authentication, or storage is required.

## 1. Keep the existing Vercel project

Use the existing JustCup Vercel project and domain. Do not create another app or switch the production deployment until the Preview checks pass.

## 2. Connect Neon Postgres

1. In the existing Vercel project, open **Integrations** or **Storage** and connect a Neon Postgres database. Choose the Neon-managed or Vercel-managed integration that is available to your account.
2. Add the database connection string to the deployment environments as the server-only variable `DATABASE_URL`. Use the pooled connection string if Neon offers one.
3. Run `drizzle/migrations/0000_create_daily_usage.sql` in the Neon SQL Editor. The app also creates this table on first use, but applying the SQL first makes setup errors easier to spot.

### Preserve existing Supabase usage statistics

The only persistent Supabase table this app uses is `daily_usage`. Temporary media is deleted after processing and does not need to be migrated. Before removing the old Supabase environment variables, run this query in the old Supabase SQL Editor. It produces one `INSERT` statement containing the existing usage history:

```sql
SELECT CASE
  WHEN count(*) = 0 THEN '-- no daily_usage rows to migrate'
  ELSE 'INSERT INTO public.daily_usage (visitor_key, day, count, updated_at) VALUES ' ||
    string_agg(
      format('(%L, %L::date, %s, %L::timestamptz)', visitor_key, day::text, count, updated_at),
      ',' ORDER BY day, visitor_key
    ) ||
    ' ON CONFLICT (visitor_key, day) DO UPDATE SET count = EXCLUDED.count, updated_at = EXCLUDED.updated_at;'
END AS migration_sql
FROM public.daily_usage;
```

Copy the returned statement and run it in the Neon SQL Editor after creating the table. This preserves today's free-use counters and the admin's seven-day statistics. If the old table has no rows, there is nothing to import.

## 3. Connect private Vercel Blob

1. In the same Vercel project, open **Storage → Create → Blob** and create a **Private** store.
2. Connect the store to the existing JustCup project for Preview and Production.
3. Vercel supplies `BLOB_STORE_ID` and its short-lived OIDC credentials automatically. The code uses signed, size-limited upload URLs so audio and MP4 bytes go directly from the browser to Blob, not through a Vercel Function.
4. For local development outside Vercel, use a server-only `BLOB_READ_WRITE_TOKEN`; it is optional on Vercel when the store is connected.

Temporary objects are private, limited to one-use paths and allowed MIME types, deleted after processing, and given a one-day expiry as a cleanup backstop.

## 4. Vercel environment variables

Set these on the existing project, for Preview and Production as appropriate. Keep secrets server-side and never use a `VITE_` prefix.

| Variable | Type | Purpose |
|---|---|---|
| `DATABASE_URL` | Secret | Neon Postgres connection string |
| `BLOB_STORE_ID` | Vercel-managed | Identifies the connected private Blob store |
| `BLOB_READ_WRITE_TOKEN` | Secret, optional | Local development or fallback when Vercel OIDC is unavailable |
| `GROQ_API_KEY` | Secret | Whisper transcription |
| `TELEGRAM_BOT_TOKEN` | Secret | Use the separate test bot token in Preview |
| `SESSION_SECRET` | Secret | Long random value used to sign admin sessions |
| `ADMIN_PASSWORD` | Secret | Admin panel password |
| `PUBLIC_APP_URL` | Public URL | Exact deployed HTTPS origin, e.g. `https://your-preview.vercel.app` |

Vercel supplies Blob OIDC credentials automatically when the store is connected. Do not copy them into source files. After Neon and Blob are working and the usage history has been imported, the old `SUPABASE_*` and `VITE_SUPABASE_*` variables can be removed.

## 5. Telegram test bot

1. Deploy a Preview version and copy its HTTPS URL.
2. Set `PUBLIC_APP_URL` to that exact HTTPS URL and redeploy the Preview deployment.
3. Set the test bot token as `TELEGRAM_BOT_TOKEN` in Preview only.
4. Open `/admin`, sign in, and press **Telegram botni sozlash**.
5. Send `/start` and a small audio file to the test bot.
6. Open the Mini App button and verify transcription, rendering, and MP4 delivery.

A Telegram bot can have only one active webhook URL. Never configure the production bot token against a Preview deployment.

## 6. Verify before production

Run locally after configuring `.env.local` from `.env.example`:

```sh
bun install
bun run test
bun run lint
bunx tsc --noEmit
bun run build
```

Then complete the manual Telegram test in `TEST_BOT_SETUP.md`. Do not switch the production bot or domain until all checks pass.
