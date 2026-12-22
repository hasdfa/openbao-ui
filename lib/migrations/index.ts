/**
 * Schema migrations for the UI database, one list for SQLite, PostgreSQL and
 * MySQL. To add one, create the next numbered file and list it here. Never edit
 * or rename one that has shipped: names are recorded in the database and sort in
 * the order they run. Listed by hand so the build bundles them.
 */
import type { Migration } from "kysely/migration";

import * as init from "./0001_init";
import * as adoptLegacySqliteTables from "./0002_adopt_legacy_sqlite_tables";

export const migrations: Record<string, Migration> = {
  "0001_init": init,
  "0002_adopt_legacy_sqlite_tables": adoptLegacySqliteTables,
};
