/**
 * Schema migrations for the UI database, one list for SQLite, PostgreSQL and
 * MySQL. Append new entries; never edit one that has shipped. Names sort in
 * the order they run.
 */
import { createHash } from "node:crypto";

import { MysqlAdapter, sql, SqliteAdapter, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * Primary key for a row: a hash of its natural key. MySQL cannot index long
 * TEXT, so hashing keeps keys of any length unique on every dialect.
 */
export function rowId(...parts: string[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

const isMysql = (db: Kysely<unknown>) => db.getExecutor().adapter instanceof MysqlAdapter;
const isSqlite = (db: Kysely<unknown>) => db.getExecutor().adapter instanceof SqliteAdapter;

export const migrations: Record<string, Migration> = {
  "0001_init": {
    async up(db: Kysely<unknown>) {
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
    },
  },

  /** SQLite stores made before this list existed keep their rows in `labels` and `config`. */
  "0002_adopt_legacy_sqlite_tables": {
    async up(db: Kysely<unknown>) {
      if (!isSqlite(db)) return;
      const { rows: legacy } = await sql<{ name: string }>`
        select name from sqlite_master where type = 'table' and name in ('labels', 'config')`.execute(db);
      if (legacy.length === 0) return;

      const { rows: labels } = await sql<Record<string, string | number | null>>`select * from labels`.execute(db);
      for (const r of labels) {
        await sql`insert into openbao_ui_labels (id, namespace, scope, ref, label, description, color, env_group, updated_at)
          values (${rowId(String(r.namespace), String(r.scope), String(r.ref))}, ${r.namespace}, ${r.scope}, ${r.ref},
            ${r.label}, ${r.description}, ${r.color}, ${r.env_group}, ${r.updated_at})`.execute(db);
      }
      const { rows: config } = await sql<{ key: string; json: string; updated_at: number }>`select * from config`.execute(db);
      for (const r of config) {
        await sql`insert into openbao_ui_config (id, key, json, updated_at)
          values (${rowId(r.key)}, ${r.key}, ${r.json}, ${r.updated_at})`.execute(db);
      }
      await sql`drop table labels`.execute(db);
      await sql`drop table config`.execute(db);
    },
  },
};
