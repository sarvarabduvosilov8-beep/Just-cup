import { date, integer, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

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
