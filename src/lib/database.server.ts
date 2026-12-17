import { neon } from "@neondatabase/serverless";

export type DailyUsageRecord = { day: string; count: number; visitor_key: string };

let query: ReturnType<typeof neon> | undefined;
let schemaReady: Promise<void> | undefined;

function database() {
  const connectionString = process.env["DATABASE_URL"];
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Connect Neon Postgres to the Vercel project.");
  }
  query ??= neon(connectionString);
  return query;
}

async function ensureDailyUsageTable(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      await database()`
        CREATE TABLE IF NOT EXISTS public.daily_usage (
          visitor_key text NOT NULL,
          day date NOT NULL,
          count integer NOT NULL DEFAULT 0,
          updated_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (visitor_key, day)
        )
      `;
    })().catch((error: unknown) => {
      schemaReady = undefined;
      throw error;
    });
  }
  await schemaReady;
}

export async function readDailyUsageCount(visitorKey: string, day: string): Promise<number> {
  await ensureDailyUsageTable();
  const rows = await database()`
    SELECT count
    FROM public.daily_usage
    WHERE visitor_key = ${visitorKey} AND day = ${day}::date
    LIMIT 1
  `;
  return Number(rows[0]?.count ?? 0);
}

export async function bumpDailyUsage(visitorKey: string, day: string): Promise<void> {
  await ensureDailyUsageTable();
  await database()`
    INSERT INTO public.daily_usage (visitor_key, day, count)
    VALUES (${visitorKey}, ${day}::date, 1)
    ON CONFLICT (visitor_key, day)
    DO UPDATE SET count = public.daily_usage.count + 1, updated_at = now()
  `;
}

export async function readDailyUsageSince(day: string): Promise<DailyUsageRecord[]> {
  await ensureDailyUsageTable();
  const rows = await database()`
    SELECT day::text AS day, count, visitor_key
    FROM public.daily_usage
    WHERE day >= ${day}::date
    ORDER BY day ASC
    LIMIT 5000
  `;
  return rows as unknown as DailyUsageRecord[];
}
