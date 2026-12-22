import { bigint, pgTable, primaryKey, text } from "drizzle-orm/pg-core";

// Prefixed so the tables can share a database with other applications.
export const labels = pgTable(
  "openbao_ui_labels",
  {
    namespace: text().notNull(),
    scope: text().notNull(),
    ref: text().notNull(),
    label: text(),
    description: text(),
    color: text(),
    env_group: text(),
    updated_at: bigint({ mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.namespace, t.scope, t.ref] })],
);

export const config = pgTable("openbao_ui_config", {
  key: text().primaryKey(),
  json: text().notNull(),
  updated_at: bigint({ mode: "number" }).notNull(),
});
