import { createHash } from "node:crypto";

import { MysqlAdapter, SqliteAdapter, type Kysely } from "kysely";

/**
 * Primary key for a row: a hash of its natural key. MySQL cannot index long
 * TEXT, so hashing keeps keys of any length unique on every dialect.
 */
export function rowId(...parts: string[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export function isMysql(db: Kysely<unknown>): boolean {
  return db.getExecutor().adapter instanceof MysqlAdapter;
}

export function isSqlite(db: Kysely<unknown>): boolean {
  return db.getExecutor().adapter instanceof SqliteAdapter;
}
