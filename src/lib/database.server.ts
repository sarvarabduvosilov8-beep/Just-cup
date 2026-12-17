import { neon } from "@neondatabase/serverless";
import { z } from "zod";

export type DailyUsageRecord = { day: string; count: number; visitor_key: string };

type LegacyDailyUsageRecord = {
  visitor_key: string;
  day: string;
  count: number;
  updated_at: string;
};

const LEGACY_MIGRATION_KEY = "supabase_daily_usage_v1";
const LEGACY_PAGE_SIZE = 1000;
const LEGACY_MAX_ROWS = 100_000;
const legacyDailyUsageSchema = z.array(
  z.object({
    visitor_key: z.string(),
    day: z.string(),
    count: z.number().int().nonnegative(),
    updated_at: z.string(),
  }),
);

let query: ReturnType<typeof neon> | undefined;
let schemaReady: Promise<void> | undefined;
let legacyMigrationReady: Promise<void> | undefined;

function database() {
  const connectionString = process.env["DATABASE_URL"];
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Connect Neon Postgres to the Vercel project.");
  }
  query ??= neon(connectionString);
  return query;
}

async function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const sql = database();
      await sql`
        CREATE TABLE IF NOT EXISTS public.daily_usage (
          visitor_key text NOT NULL,
          day date NOT NULL,
          count integer NOT NULL DEFAULT 0,
          updated_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (visitor_key, day)
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS public.justcup_migrations (
          migration_key text PRIMARY KEY,
          completed_at timestamptz NOT NULL DEFAULT now()
        )
      `;
    })().catch((error: unknown) => {
      schemaReady = undefined;
      throw error;
    });
  }
  await schemaReady;
}

async function importLegacyDailyUsage(): Promise<void> {
  const supabaseUrl = process.env["SUPABASE_URL"];
  const serviceRoleKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!supabaseUrl && !serviceRoleKey) return;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for the one-time usage migration.");
  }

  const sql = database();
  const completed = await sql`
    SELECT migration_key
    FROM public.justcup_migrations
    WHERE migration_key = ${LEGACY_MIGRATION_KEY}
    LIMIT 1
  `;
  if (completed.length > 0) return;

  const endpoint = new URL("/rest/v1/daily_usage", `${supabaseUrl.replace(/\/+$/, "")}/`);
  endpoint.searchParams.set("select", "visitor_key,day,count,updated_at");
  endpoint.searchParams.set("order", "day.asc,visitor_key.asc");
  endpoint.searchParams.set("limit", String(LEGACY_PAGE_SIZE));

  let offset = 0;
  let imported = 0;
  while (true) {
    endpoint.searchParams.set("offset", String(offset));
    const response = await fetch(endpoint, {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        Accept: "application/json",
      },
    });
    if (!response.ok) {
      throw new Error(`Legacy daily_usage export failed with HTTP ${response.status}.`);
    }

    const parsed = legacyDailyUsageSchema.safeParse(await response.json());
    if (!parsed.success) throw new Error("Legacy daily_usage export returned an unexpected format.");
    const rows: LegacyDailyUsageRecord[] = parsed.data;
    if (rows.length === 0) break;
    if (imported + rows.length > LEGACY_MAX_ROWS) {
      throw new Error(`Legacy daily_usage contains more than ${LEGACY_MAX_ROWS} rows; use the manual SQL migration.`);
    }

    await sql`
      INSERT INTO public.daily_usage (visitor_key, day, count, updated_at)
      SELECT visitor_key, day, count, updated_at
      FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
        AS imported_rows(visitor_key text, day date, count integer, updated_at timestamptz)
      ON CONFLICT (visitor_key, day)
      DO UPDATE SET count = EXCLUDED.count, updated_at = EXCLUDED.updated_at
    `;

    imported += rows.length;
    offset += rows.length;
    if (rows.length < LEGACY_PAGE_SIZE) break;
  }

  await sql`
    INSERT INTO public.justcup_migrations (migration_key)
    VALUES (${LEGACY_MIGRATION_KEY})
    ON CONFLICT (migration_key) DO NOTHING
  `;
  console.info(`[database] imported ${imported} legacy daily_usage rows`);
}

async function ensureDatabaseReady(): Promise<void> {
  await ensureSchema();
  if (!legacyMigrationReady) {
    legacyMigrationReady = importLegacyDailyUsage().catch((error: unknown) => {
      console.error(
        "[database] legacy daily_usage import failed; continuing with Neon without historical rows",
        error,
      );
    });
  }
  await legacyMigrationReady;
}

export async function readDailyUsageCount(visitorKey: string, day: string): Promise<number> {
  await ensureDatabaseReady();
  const rows = await database()`
    SELECT count
    FROM public.daily_usage
    WHERE visitor_key = ${visitorKey} AND day = ${day}::date
    LIMIT 1
  `;
  return Number(rows[0]?.count ?? 0);
}

export async function bumpDailyUsage(visitorKey: string, day: string): Promise<void> {
  await ensureDatabaseReady();
  await database()`
    INSERT INTO public.daily_usage (visitor_key, day, count)
    VALUES (${visitorKey}, ${day}::date, 1)
    ON CONFLICT (visitor_key, day)
    DO UPDATE SET count = public.daily_usage.count + 1, updated_at = now()
  `;
}

export async function readDailyUsageSince(day: string): Promise<DailyUsageRecord[]> {
  await ensureDatabaseReady();
  const rows = await database()`
    SELECT day::text AS day, count, visitor_key
    FROM public.daily_usage
    WHERE day >= ${day}::date
    ORDER BY day ASC
    LIMIT 5000
  `;
  return rows as unknown as DailyUsageRecord[];
}
