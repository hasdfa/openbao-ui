import { bigint, mediumtext, mysqlTable, primaryKey, text, varchar } from "drizzle-orm/mysql-core";

// Prefixed so the tables can share a database with other applications. Key
// lengths stay under InnoDB's 3072-byte index limit in utf8mb4.
export const labels = mysqlTable(
  "openbao_ui_labels",
  {
    namespace: varchar({ length: 255 }).notNull(),
    scope: varchar({ length: 32 }).notNull(),
    ref: varchar({ length: 400 }).notNull(),
    label: text(),
    description: text(),
    color: text(),
    env_group: text(),
    updated_at: bigint({ mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.namespace, t.scope, t.ref] })],
);

export const config = mysqlTable("openbao_ui_config", {
  key: varchar({ length: 700 }).primaryKey(),
  json: mediumtext().notNull(),
  updated_at: bigint({ mode: "number" }).notNull(),
});
