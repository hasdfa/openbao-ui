import { sql, type Kysely } from "kysely";

import { isSqlite, rowId } from "./helpers";

/** SQLite stores made before this list existed keep their rows in `labels` and `config`. */
export async function up(db: Kysely<unknown>): Promise<void> {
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
}
