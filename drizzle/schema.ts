import {
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const dailyUsage = pgTable(
  "daily_usage",
  {
    visitorKey: text("visitor_key").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    count: integer("count").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.visitorKey, table.day] })],
);



export const studioProjects = pgTable(
  "studio_projects",
  {
    id: uuid("id").primaryKey(),
    ownerKey: text("owner_key").notNull(),
    title: text("title").notNull(),
    sourceFileName: text("source_file_name").notNull(),
    audioPath: text("audio_path").notNull(),
    backgroundPath: text("background_path"),
    backgroundKind: text("background_kind"),
    backgroundFileName: text("background_file_name"),
    renderPath: text("render_path"),
    renderFileName: text("render_file_name"),
    renderSize: integer("render_size"),
    lines: jsonb("lines").notNull(),
    settings: jsonb("settings").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("studio_projects_owner_updated_idx").on(table.ownerKey, table.updatedAt)],
);

export const studioTextVideos = pgTable(
  "studio_text_videos",
  {
    id: uuid("id").primaryKey(),
    ownerKey: text("owner_key").notNull(),
    title: text("title").notNull(),
    renderPath: text("render_path").notNull(),
    renderFileName: text("render_file_name").notNull(),
    renderSize: integer("render_size").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("studio_text_videos_owner_updated_idx").on(table.ownerKey, table.updatedAt)],
);

export const adminPasskeys = pgTable(
  "admin_passkeys",
  {
    id: uuid("id").primaryKey(),
    credentialId: text("credential_id").notNull().unique(),
    publicKey: text("public_key").notNull(),
    counter: integer("counter").notNull().default(0),
    transports: jsonb("transports").notNull().default([]),
    deviceName: text("device_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [index("admin_passkeys_created_at_idx").on(table.createdAt)],
);
