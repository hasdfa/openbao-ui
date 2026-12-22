import { sql, type Kysely } from "kysely";

import { isMysql } from "./helpers";

export async function up(db: Kysely<unknown>): Promise<void> {
  const mysql = isMysql(db);
  // utf8mb4_bin: MySQL compares and sorts strings case-sensitively, as SQLite does.
  const binary = mysql ? sql`character set utf8mb4 collate utf8mb4_bin` : sql``;
  await db.schema
    .createTable("openbao_ui_labels")
    .addColumn("id", "varchar(64)", (c) => c.primaryKey())
    .addColumn("namespace", "text", (c) => c.notNull())
    .addColumn("scope", "varchar(32)", (c) => c.notNull())
    .addColumn("ref", "text", (c) => c.notNull())
    .addColumn("label", "text")
    .addColumn("description", "text")
    .addColumn("color", "text")
    .addColumn("env_group", "text")
    .addColumn("updated_at", "bigint", (c) => c.notNull())
    .modifyEnd(binary)
    .execute();
  // MySQL can only index a prefix of a TEXT column.
  await (mysql
    ? sql`create index openbao_ui_labels_namespace on openbao_ui_labels (namespace(191))`.execute(db)
    : db.schema.createIndex("openbao_ui_labels_namespace").on("openbao_ui_labels").column("namespace").execute());
  await db.schema
    .createTable("openbao_ui_config")
    .addColumn("id", "varchar(64)", (c) => c.primaryKey())
    .addColumn("key", "text", (c) => c.notNull())
    // TEXT caps at 64 KB on MySQL; credential lists can outgrow that.
    .addColumn("json", mysql ? sql`mediumtext` : "text", (c) => c.notNull())
    .addColumn("updated_at", "bigint", (c) => c.notNull())
    .modifyEnd(binary)
    .execute();
}
