import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Names match the tables ui.db had before Drizzle, so existing stores keep their data.
export const labels = sqliteTable(
  "labels",
  {
    namespace: text().notNull(),
    scope: text().notNull(),
    ref: text().notNull(),
    label: text(),
    description: text(),
    color: text(),
    env_group: text(),
    updated_at: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.namespace, t.scope, t.ref] })],
);

export const config = sqliteTable("config", {
  key: text().primaryKey(),
  json: text().notNull(),
  updated_at: integer().notNull(),
});
