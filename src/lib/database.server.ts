import { neon } from "@neondatabase/serverless";
import { z } from "zod";

export type DailyUsageRecord = { day: string; count: number; visitor_key: string };

export type StudioProjectRecord = {
  id: string;
  owner_key: string;
  title: string;
  source_file_name: string;
  audio_path: string;
  background_path: string | null;
  background_kind: string | null;
  background_file_name: string | null;
  render_path: string | null;
  render_file_name: string | null;
  render_size: number | null;
  lines: unknown;
  settings: unknown;
  created_at: string;
  updated_at: string;
};

export type StudioProjectInput = Omit<
  StudioProjectRecord,
  "created_at" | "updated_at" | "render_path" | "render_file_name" | "render_size"
>;

export type StudioTextVideoRecord = {
  id: string;
  owner_key: string;
  title: string;
  render_path: string;
  render_file_name: string;
  render_size: number;
  updated_at: string;
};

export type StudioTextVideoInput = Omit<StudioTextVideoRecord, "updated_at">;

export type AdminPasskeyRecord = {
  id: string;
  credential_id: string;
  public_key: string;
  counter: number;
  transports: unknown;
  device_name: string;
  created_at: string;
  last_used_at: string | null;
};

export type AdminPasskeyInput = {
  id: string;
  credentialId: string;
  publicKey: string;
  counter: number;
  transports: string[];
  deviceName: string;
};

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

type DatabaseQuery = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>;

let query: DatabaseQuery | undefined;
let schemaReady: Promise<void> | undefined;
let legacyMigrationReady: Promise<void> | undefined;

function database(): DatabaseQuery {
  const connectionString = process.env["DATABASE_URL"];
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Connect Neon Postgres to the Vercel project.");
  }
  query ??= neon(connectionString) as unknown as DatabaseQuery;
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
      await sql`
        CREATE TABLE IF NOT EXISTS public.studio_projects (
          id uuid PRIMARY KEY,
          owner_key text NOT NULL,
          title text NOT NULL,
          source_file_name text NOT NULL,
          audio_path text NOT NULL,
          background_path text,
          background_kind text,
          background_file_name text,
          render_path text,
          render_file_name text,
          render_size integer,
          lines jsonb NOT NULL,
          settings jsonb NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          CHECK (
            (background_path IS NULL AND background_kind IS NULL AND background_file_name IS NULL)
            OR
            (background_path IS NOT NULL AND background_kind IS NOT NULL AND background_kind IN ('image', 'video') AND background_file_name IS NOT NULL)
          )
        )
      `;
      await sql`ALTER TABLE public.studio_projects ADD COLUMN IF NOT EXISTS render_path text`;
      await sql`ALTER TABLE public.studio_projects ADD COLUMN IF NOT EXISTS render_file_name text`;
      await sql`ALTER TABLE public.studio_projects ADD COLUMN IF NOT EXISTS render_size integer`;
      await sql`
        CREATE INDEX IF NOT EXISTS studio_projects_owner_updated_idx
        ON public.studio_projects (owner_key, updated_at DESC)
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS public.studio_text_videos (
          id uuid PRIMARY KEY,
          owner_key text NOT NULL,
          title text NOT NULL,
          render_path text NOT NULL,
          render_file_name text NOT NULL,
          render_size integer NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS studio_text_videos_owner_updated_idx
        ON public.studio_text_videos (owner_key, updated_at DESC)
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS public.admin_passkeys (
          id uuid PRIMARY KEY,
          credential_id text NOT NULL UNIQUE,
          public_key text NOT NULL,
          counter integer NOT NULL DEFAULT 0,
          transports jsonb NOT NULL DEFAULT '[]'::jsonb,
          device_name text NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          last_used_at timestamptz
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS admin_passkeys_created_at_idx
        ON public.admin_passkeys (created_at DESC)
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
  return Number((rows[0] as { count: number | string } | undefined)?.count ?? 0);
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



type StudioProjectListRecord = Pick<
  StudioProjectRecord,
  | "id"
  | "title"
  | "source_file_name"
  | "background_file_name"
  | "render_file_name"
  | "render_size"
  | "updated_at"
>;

export async function listStudioProjectRecords(ownerKey: string): Promise<StudioProjectListRecord[]> {
  await ensureSchema();
  const rows = await database()`
    SELECT id, title, source_file_name, background_file_name, render_file_name, render_size, updated_at::text AS updated_at
    FROM public.studio_projects
    WHERE owner_key = ${ownerKey}
    ORDER BY updated_at DESC
    LIMIT 100
  `;
  return rows as unknown as StudioProjectListRecord[];
}

export async function getStudioProjectRecord(
  ownerKey: string,
  id: string,
): Promise<StudioProjectRecord | null> {
  await ensureSchema();
  const rows = await database()`
    SELECT
      id, owner_key, title, source_file_name, audio_path, background_path,
      background_kind, background_file_name, render_path, render_file_name, render_size,
      lines, settings, created_at::text AS created_at, updated_at::text AS updated_at
    FROM public.studio_projects
    WHERE owner_key = ${ownerKey} AND id = ${id}::uuid
    LIMIT 1
  `;
  return (rows[0] as unknown as StudioProjectRecord | undefined) ?? null;
}

export async function getStudioProjectVideoRecord(
  ownerKey: string,
  id: string,
): Promise<
  Pick<
    StudioProjectRecord,
    "id" | "title" | "source_file_name" | "audio_path" | "render_path" | "render_file_name"
  > | null
> {
  await ensureSchema();
  const rows = await database()`
    SELECT id, title, source_file_name, audio_path, render_path, render_file_name
    FROM public.studio_projects
    WHERE owner_key = ${ownerKey} AND id = ${id}::uuid
    LIMIT 1
  `;
  return (
    (rows[0] as unknown as Pick<
      StudioProjectRecord,
      "id" | "title" | "source_file_name" | "audio_path" | "render_path" | "render_file_name"
    > | undefined) ?? null
  );
}

export async function saveStudioProjectRecord(
  input: StudioProjectInput,
): Promise<{ project: StudioProjectRecord; previousPaths: string[] }> {
  const existing = await getStudioProjectRecord(input.owner_key, input.id);
  const rows = await database()`
    INSERT INTO public.studio_projects (
      id, owner_key, title, source_file_name, audio_path,
      background_path, background_kind, background_file_name, lines, settings
    )
    VALUES (
      ${input.id}::uuid, ${input.owner_key}, ${input.title}, ${input.source_file_name}, ${input.audio_path},
      ${input.background_path}, ${input.background_kind}, ${input.background_file_name},
      ${JSON.stringify(input.lines)}::jsonb, ${JSON.stringify(input.settings)}::jsonb
    )
    ON CONFLICT (id) DO UPDATE SET
      title = EXCLUDED.title,
      source_file_name = EXCLUDED.source_file_name,
      audio_path = EXCLUDED.audio_path,
      background_path = EXCLUDED.background_path,
      background_kind = EXCLUDED.background_kind,
      background_file_name = EXCLUDED.background_file_name,
      render_path = NULL,
      render_file_name = NULL,
      render_size = NULL,
      lines = EXCLUDED.lines,
      settings = EXCLUDED.settings,
      updated_at = now()
    WHERE studio_projects.owner_key = EXCLUDED.owner_key
    RETURNING
      id, owner_key, title, source_file_name, audio_path, background_path,
      background_kind, background_file_name, render_path, render_file_name, render_size,
      lines, settings, created_at::text AS created_at, updated_at::text AS updated_at
  `;
  const project = rows[0] as unknown as StudioProjectRecord | undefined;
  if (!project) throw new Error("Loyiha saqlanmadi. Qayta urinib ko‘ring.");
  const previousPaths = existing
    ? [existing.audio_path, existing.background_path, existing.render_path].filter(
        (path): path is string => Boolean(path),
      )
    : [];
  return { project, previousPaths };
}

export type StudioProjectRenderRecord = Pick<
  StudioProjectRecord,
  "id" | "title" | "render_path" | "render_file_name" | "render_size"
>;

export async function getStudioProjectRenderRecord(
  ownerKey: string,
  id: string,
): Promise<StudioProjectRenderRecord | null> {
  await ensureSchema();
  const rows = await database()`
    SELECT id, title, render_path, render_file_name, render_size
    FROM public.studio_projects
    WHERE owner_key = ${ownerKey} AND id = ${id}::uuid
    LIMIT 1
  `;
  return (rows[0] as unknown as StudioProjectRenderRecord | undefined) ?? null;
}

export async function saveStudioProjectRenderRecord(
  ownerKey: string,
  id: string,
  renderPath: string,
  renderFileName: string,
  renderSize: number,
): Promise<{ previousPath: string | null }> {
  const existing = await getStudioProjectRenderRecord(ownerKey, id);
  if (!existing) throw new Error("Loyiha kutubxonada topilmadi.");
  const rows = await database()`
    UPDATE public.studio_projects
    SET render_path = ${renderPath}, render_file_name = ${renderFileName}, render_size = ${renderSize}, updated_at = now()
    WHERE owner_key = ${ownerKey} AND id = ${id}::uuid
    RETURNING id
  `;
  if (rows.length === 0) throw new Error("MP4 loyiha bilan saqlanmadi.");
  return { previousPath: existing.render_path };
}

export async function deleteStudioProjectRecord(
  ownerKey: string,
  id: string,
): Promise<{ audio_path: string; background_path: string | null; render_path: string | null } | null> {
  await ensureSchema();
  const rows = await database()`
    DELETE FROM public.studio_projects
    WHERE owner_key = ${ownerKey} AND id = ${id}::uuid
    RETURNING audio_path, background_path, render_path
  `;
  return (
    rows[0] as
      | { audio_path: string; background_path: string | null; render_path: string | null }
      | undefined
  ) ?? null;
}

export async function listStudioTextVideoRecords(
  ownerKey: string,
): Promise<Array<Pick<StudioTextVideoRecord, "id" | "title" | "render_file_name" | "render_size" | "updated_at">>> {
  await ensureSchema();
  const rows = await database()`
    SELECT id, title, render_file_name, render_size, updated_at::text AS updated_at
    FROM public.studio_text_videos
    WHERE owner_key = ${ownerKey}
    ORDER BY updated_at DESC
    LIMIT 100
  `;
  return rows as unknown as Array<
    Pick<StudioTextVideoRecord, "id" | "title" | "render_file_name" | "render_size" | "updated_at">
  >;
}

export async function getStudioTextVideoRecord(
  ownerKey: string,
  id: string,
): Promise<StudioTextVideoRecord | null> {
  await ensureSchema();
  const rows = await database()`
    SELECT id, owner_key, title, render_path, render_file_name, render_size, updated_at::text AS updated_at
    FROM public.studio_text_videos
    WHERE owner_key = ${ownerKey} AND id = ${id}::uuid
    LIMIT 1
  `;
  return (rows[0] as unknown as StudioTextVideoRecord | undefined) ?? null;
}

export async function saveStudioTextVideoRecord(
  input: StudioTextVideoInput,
): Promise<{ video: StudioTextVideoRecord; previousPath: string | null }> {
  const existing = await getStudioTextVideoRecord(input.owner_key, input.id);
  const rows = await database()`
    INSERT INTO public.studio_text_videos (
      id, owner_key, title, render_path, render_file_name, render_size
    )
    VALUES (
      ${input.id}::uuid, ${input.owner_key}, ${input.title}, ${input.render_path},
      ${input.render_file_name}, ${input.render_size}
    )
    ON CONFLICT (id) DO UPDATE SET
      title = EXCLUDED.title,
      render_path = EXCLUDED.render_path,
      render_file_name = EXCLUDED.render_file_name,
      render_size = EXCLUDED.render_size,
      updated_at = now()
    WHERE studio_text_videos.owner_key = EXCLUDED.owner_key
    RETURNING id, owner_key, title, render_path, render_file_name, render_size, updated_at::text AS updated_at
  `;
  const video = rows[0] as unknown as StudioTextVideoRecord | undefined;
  if (!video) throw new Error("Matnli video kutubxonaga saqlanmadi. Qayta urinib ko‘ring.");
  return { video, previousPath: existing?.render_path ?? null };
}

export async function deleteStudioTextVideoRecord(
  ownerKey: string,
  id: string,
): Promise<{ render_path: string } | null> {
  await ensureSchema();
  const rows = await database()`
    DELETE FROM public.studio_text_videos
    WHERE owner_key = ${ownerKey} AND id = ${id}::uuid
    RETURNING render_path
  `;
  return (rows[0] as unknown as { render_path: string } | undefined) ?? null;
}

export async function listAdminPasskeyRecords(): Promise<AdminPasskeyRecord[]> {
  await ensureSchema();
  const rows = await database()`
    SELECT
      id, credential_id, public_key, counter, transports, device_name,
      created_at::text AS created_at, last_used_at::text AS last_used_at
    FROM public.admin_passkeys
    ORDER BY created_at DESC
    LIMIT 20
  `;
  return rows as unknown as AdminPasskeyRecord[];
}

export async function findAdminPasskeyRecord(credentialId: string): Promise<AdminPasskeyRecord | null> {
  await ensureSchema();
  const rows = await database()`
    SELECT
      id, credential_id, public_key, counter, transports, device_name,
      created_at::text AS created_at, last_used_at::text AS last_used_at
    FROM public.admin_passkeys
    WHERE credential_id = ${credentialId}
    LIMIT 1
  `;
  return (rows[0] as unknown as AdminPasskeyRecord | undefined) ?? null;
}

export async function createAdminPasskeyRecord(input: AdminPasskeyInput): Promise<AdminPasskeyRecord> {
  await ensureSchema();
  const rows = await database()`
    INSERT INTO public.admin_passkeys (id, credential_id, public_key, counter, transports, device_name)
    VALUES (
      ${input.id}::uuid, ${input.credentialId}, ${input.publicKey}, ${input.counter},
      ${JSON.stringify(input.transports)}::jsonb, ${input.deviceName}
    )
    RETURNING
      id, credential_id, public_key, counter, transports, device_name,
      created_at::text AS created_at, last_used_at::text AS last_used_at
  `;
  const record = rows[0] as unknown as AdminPasskeyRecord | undefined;
  if (!record) throw new Error("Face ID qurilmasi saqlanmadi. Qayta urinib ko‘ring.");
  return record;
}

export async function updateAdminPasskeyCounter(id: string, counter: number): Promise<void> {
  await ensureSchema();
  await database()`
    UPDATE public.admin_passkeys
    SET counter = ${counter}, last_used_at = now()
    WHERE id = ${id}::uuid
  `;
}

export async function deleteAdminPasskeyRecord(id: string): Promise<boolean> {
  await ensureSchema();
  const rows = await database()`
    DELETE FROM public.admin_passkeys
    WHERE id = ${id}::uuid
    RETURNING id
  `;
  return rows.length > 0;
}
