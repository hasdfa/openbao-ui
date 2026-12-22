/**
 * The UI's own store for metadata that OpenBao does not model.
 *
 * This is the BFF's small stateful layer. It holds NON-SECRET presentation and
 * configuration data — friendly "nicer naming" labels for namespaces / mounts /
 * paths, and UI config (branding, login customization). Secrets, identity and
 * all real authorization stay native to OpenBao.
 *
 * Server-only: imported exclusively by route handlers (Node runtime). By default
 * it is a SQLite file on the same writable volume as OpenBao's storage (default
 * /bao/file/ui.db; override with UI_DB_PATH, ":memory:" is honored for tests),
 * through Node's built-in `node:sqlite` (no native dependency). Set UI_DB_URL to
 * a PostgreSQL or MySQL/MariaDB URL to keep it there instead, with no writable
 * filesystem. Queries go through Kysely; the schema is lib/migrations.
 */
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

import {
  Kysely,
  MysqlDialect,
  PostgresDialect,
  sql,
  SqliteDialect,
  type SqliteDatabase,
} from "kysely";
import { Migrator } from "kysely/migration";

import { migrations } from "@/lib/migrations";
import { rowId } from "@/lib/migrations/helpers";

export type LabelScope = "workspace" | "environment" | "project";

/** A friendly-naming row keyed to a native OpenBao path. */
export type Label = {
  namespace: string; // OpenBao namespace the ref lives in ("" = root)
  scope: LabelScope; // workspace=namespace, environment=mount, project=path
  ref: string; // the native key (namespace path, mount path, or project path)
  label: string | null;
  description: string | null;
  color: string | null;
  env_group: string | null; // e.g. "dev" | "staging" | "prod" for environments
  updated_at: number;
};

/** Table types for Kysely. */
type Database = {
  openbao_ui_labels: Label & { id: string };
  openbao_ui_config: { id: string; key: string; json: string; updated_at: number };
};

type Store = {
  db: Kysely<Database>;
  dialect: "sqlite" | "postgres" | "mysql";
};

export function externalStoreUrl(): string | null {
  return process.env.UI_DB_URL?.trim() || null;
}

function dbPath(): string {
  return process.env.UI_DB_PATH ?? "/bao/file/ui.db";
}

let _store: Promise<Store> | null = null;

function store(): Promise<Store> {
  // Forget a failed open so the next request retries instead of failing forever.
  _store ??= openStore().catch((err) => {
    _store = null;
    throw err;
  });
  return _store;
}

async function openStore(): Promise<Store> {
  const url = externalStoreUrl();
  const s = url ? await openExternal(url) : openSqlite();
  try {
    const { error } = await new Migrator({
      db: s.db,
      provider: { getMigrations: async () => migrations },
      migrationTableName: "openbao_ui_migrations",
      migrationLockTableName: "openbao_ui_migrations_lock",
    }).migrateToLatest();
    if (error) throw error;
    return s;
  } catch (err) {
    // Close what we opened: every retry would otherwise leak a pool or file handle.
    await s.db.destroy().catch(() => {});
    throw err;
  }
}

function openSqlite(): Store {
  const path = dbPath();
  if (path !== ":memory:") {
    try {
      mkdirSync(dirname(path), { recursive: true });
    } catch {
      // directory already exists / not creatable — let the open call surface it
    }
  }
  const d = new DatabaseSync(path);
  d.exec(
    "PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;",
  );
  try {
    upgradeLegacyStore(d, path);
    backupBeforeKyselyMigrations(d, path);
  } catch (err) {
    d.close();
    throw err;
  }
  return { db: new Kysely<Database>({ dialect: new SqliteDialect({ database: sqliteDatabase(d) }) }), dialect: "sqlite" };
}

/** Kysely's SQLite driver is written for better-sqlite3; node:sqlite differs in two names. */
function sqliteDatabase(d: DatabaseSync): SqliteDatabase {
  return {
    close: () => d.close(),
    get inTransaction() {
      return d.isTransaction;
    },
    prepare(query) {
      const stmt = d.prepare(query);
      const args = (p: ReadonlyArray<unknown>) => p as SQLInputValue[];
      return {
        reader: stmt.columns().length > 0,
        all: (p) => stmt.all(...args(p)),
        run: (p) => stmt.run(...args(p)),
        iterate: (p) => stmt.iterate(...args(p)),
      };
    },
  };
}

async function openExternal(url: string): Promise<Store> {
  const scheme = url.slice(0, url.indexOf(":")).toLowerCase();
  if (scheme === "postgres" || scheme === "postgresql") {
    const { Pool } = await import("pg");
    return { db: new Kysely<Database>({ dialect: new PostgresDialect({ pool: new Pool({ connectionString: url, max: 5 }) }) }), dialect: "postgres" };
  }
  if (scheme === "mysql" || scheme === "mariadb") {
    const { createPool } = await import("mysql2");
    const pool = createPool({ uri: url.replace(/^mariadb:/i, "mysql:"), connectionLimit: 5 });
    return { db: new Kysely<Database>({ dialect: new MysqlDialect({ pool }) }), dialect: "mysql" };
  }
  // Never echo the URL: it usually carries a password.
  throw new Error(`UI_DB_URL: unsupported scheme "${scheme}" (use postgres or mysql)`);
}

/**
 * Snapshot a SQLite store before Kysely migrations change it. Exactly one backup
 * per target migration, for the same reason as backupBeforeMigration below.
 */
function backupBeforeKyselyMigrations(d: DatabaseSync, path: string) {
  if (path === ":memory:" || isFreshDatabase(d)) return;
  const applied = new Set(
    hasTable(d, "openbao_ui_migrations")
      ? (d.prepare("SELECT name FROM openbao_ui_migrations").all() as { name: string }[]).map((r) => r.name)
      : [],
  );
  const pending = Object.keys(migrations).sort().filter((name) => !applied.has(name));
  if (pending.length === 0) return;
  const dest = `${path}.pre-${pending.at(-1)}.bak`;
  const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
  d.prepare("VACUUM INTO ?").run(tmp);
  renameSync(tmp, dest);
}

function hasTable(d: DatabaseSync, name: string): boolean {
  return d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;
}

/**
 * The last schema version kept in PRAGMA user_version, before Kysely migrations.
 * Frozen: new schema changes go to lib/migrations.
 */
const SCHEMA_VERSION = 2;

function userVersion(d: DatabaseSync): number {
  // A PRAGMA read comes back as a single row named after the pragma.
  const row = d.prepare("PRAGMA user_version").get() as { user_version: number };
  return row.user_version;
}

function setUserVersion(d: DatabaseSync, v: number) {
  // "PRAGMA user_version = ?" is a syntax error — SQLite wants a literal here.
  // v is a module constant, never caller input; the guard keeps it that way.
  if (!Number.isInteger(v)) throw new Error("schema version must be an integer");
  d.exec(`PRAGMA user_version = ${v}`);
}

/**
 * A brand-new store has no tables yet. Probed through sqlite_master rather than
 * the filesystem: opening the connection and setting journal_mode = WAL has
 * already created the file by the time we get here.
 */
function isFreshDatabase(d: DatabaseSync): boolean {
  const row = d.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'").get() as { n: number };
  return row.n === 0;
}

/** Tables from before Kysely migrations: `labels` and `config`. */
function hasLegacyTables(d: DatabaseSync): boolean {
  return hasTable(d, "labels") || hasTable(d, "config");
}

/**
 * Snapshot the store beside itself before a destructive migration. VACUUM INTO
 * writes one consistent file (WAL folded in, no -wal/-shm sidecars) and MUST run
 * outside a transaction.
 *
 * Exactly one backup is kept: a failed migration is retried on every request,
 * so a fresh file per attempt would fill the volume OpenBao itself lives on.
 * The snapshot goes to a unique temp name (SQLite refuses an existing
 * destination, and a concurrent process may be doing the same) and is renamed
 * over the backup only if it still predates the migration.
 */
function backupBeforeMigration(d: DatabaseSync, path: string, to: number): string {
  const dest = `${path}.pre-v${to}.bak`;
  const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
  // Bound parameter, not interpolation: a double-quoted path parses as an
  // identifier ("no such column: /bao/file/ui.db").
  d.prepare("VACUUM INTO ?").run(tmp);
  // Another process may have committed the migration between our version check
  // and the snapshot; that snapshot must not replace the real pre-migration one.
  const snap = new DatabaseSync(tmp, { readOnly: true });
  const stillOld = userVersion(snap) < to;
  snap.close();
  if (stillOld) renameSync(tmp, dest);
  else rmSync(tmp, { force: true });
  return dest;
}

/** v1 -> v2: the 'application' label scope was renamed to 'project'. */
function renameApplicationScope(d: DatabaseSync) {
  // Plain UPDATE, never OR REPLACE: a (namespace, 'project', ref) row cannot
  // exist in a v1 store, and if one somehow does we want the PK conflict to
  // abort the migration rather than silently drop somebody's label.
  d.exec("UPDATE labels SET scope = 'project' WHERE scope = 'application'");
}

const OLD_CRED_PREFIX = "app-credentials::";
const NEW_CRED_PREFIX = "project-credentials::";

/**
 * Rename `app` to `project` on every credential in one stored array. Throws
 * rather than salvaging: these rows are the only record of which AppRoles the UI
 * issued, so a half-migrated row would orphan live credentials in OpenBao with
 * nothing left pointing at them.
 */
function renameAppField(key: string, json: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (err) {
    throw new Error(
      `config row "${key}" holds unparseable JSON (${String(err)}); refusing to migrate it`,
    );
  }
  if (!Array.isArray(parsed)) {
    throw new Error(
      `config row "${key}" is not an array of credentials; refusing to migrate it`,
    );
  }
  return JSON.stringify(
    parsed.map((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
      const cred = { ...(entry as Record<string, unknown>) };
      if ("app" in cred) {
        cred.project = cred.app;
        delete cred.app;
      }
      return cred;
    }),
  );
}

/**
 * v1 -> v2: `app-credentials::<ns>` becomes `project-credentials::<ns>`. The
 * namespace suffix is arbitrary, so rows are found with LIKE — '%' also covers
 * the empty suffix the root namespace uses ("app-credentials::").
 */
function renameCredentialKeys(d: DatabaseSync) {
  const rows = d
    .prepare("SELECT key, json FROM config WHERE key LIKE ? ORDER BY key")
    .all(`${OLD_CRED_PREFIX}%`) as { key: string; json: string }[];

  // Updating the TEXT PRIMARY KEY in place keeps updated_at, which records when
  // an operator last saved these credentials — not when we rewrote a field name.
  const update = d.prepare("UPDATE config SET key = ?, json = ? WHERE key = ?");
  for (const row of rows) {
    // Slice the prefix; do NOT use SQL replace() on the whole key — a namespace
    // that itself contained the prefix would get rewritten twice.
    const next = NEW_CRED_PREFIX + row.key.slice(OLD_CRED_PREFIX.length);
    update.run(next, renameAppField(row.key, row.json), row.key);
  }
  // access-roles::<ns>, role-templates::<ns>, onboarding::<ns> and ui are
  // deliberately untouched: their objects key on `name` / have no `app` field.
}

/**
 * Bring a store from before Kysely migrations up to v2, the shape migration
 * 0002 adopts. Called once per connection from openSqlite().
 *
 * The version lives in PRAGMA user_version — a header field, so there is no meta
 * table to bootstrap, and it rolls back with the surrounding transaction. v1 is
 * implicit: the default 0 *with the legacy tables present*. Any other store is
 * stamped v2 with no rename pass and no .bak left behind.
 *
 * Nothing in here may call store(), getConfig() or setConfig(): the store is not
 * ready until this returns, so a helper call would open a SECOND connection that
 * blocks on our own write lock.
 */
function upgradeLegacyStore(d: DatabaseSync, path: string) {
  if (userVersion(d) >= SCHEMA_VERSION) return;
  if (!hasLegacyTables(d)) {
    setUserVersion(d, SCHEMA_VERSION);
    return;
  }

  // VACUUM INTO cannot run inside a transaction, so the snapshot is taken before
  // BEGIN. Nothing destructive has happened yet, so a crash in the gap only
  // leaves a backup the next attempt supersedes. Skipped for :memory: (no file)
  const backup = path === ":memory:" ? null : backupBeforeMigration(d, path, SCHEMA_VERSION);

  // BEGIN IMMEDIATE, not a bare BEGIN: a deferred transaction takes a read lock
  // first, and the read->write upgrade can return SQLITE_BUSY *immediately*
  // without honoring busy_timeout. IMMEDIATE takes the write lock up front,
  // which is what busy_timeout actually waits on when a second process on the
  // same volume is migrating.
  d.exec("BEGIN IMMEDIATE");
  try {
    // Re-read under the write lock: another process may have finished while we
    // were queued behind it.
    if (userVersion(d) >= SCHEMA_VERSION) {
      d.exec("COMMIT");
      return;
    }
    renameApplicationScope(d);
    renameCredentialKeys(d);
    setUserVersion(d, SCHEMA_VERSION);
    d.exec("COMMIT");
  } catch (err) {
    // A statement-level failure leaves the transaction open and rollbackable. An
    // I/O-level failure may have already unwound it, in which case ROLLBACK
    // itself throws "no transaction is active" — swallow that so the real cause
    // survives.
    try {
      d.exec("ROLLBACK");
    } catch {
      // already unwound by SQLite
    }
    throw new Error(
      `ui.db migration to v${SCHEMA_VERSION} failed and was rolled back${
        backup ? ` (pre-migration backup: ${backup})` : ""
      }: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err },
    );
  }
}

/** Test-only: close and forget the connection so a fresh UI_DB_PATH / UI_DB_URL is picked up. */
export async function __closeDb() {
  const pending = _store;
  _store = null;
  await (await pending?.catch(() => null))?.db.destroy();
}

/**
 * Write one consistent copy of a SQLite store (WAL folded in) for a backup and
 * return its bytes. VACUUM INTO refuses an existing file, so it writes into a
 * fresh temp dir.
 */
export async function exportDatabase(): Promise<Buffer> {
  const { db, dialect } = await store();
  if (dialect !== "sqlite") throw new Error("only a SQLite store can be exported");
  const dir = mkdtempSync(join(tmpdir(), "ui-db-export-"));
  try {
    const file = join(dir, "ui.db");
    await sql`VACUUM INTO ${file}`.execute(db);
    return readFileSync(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const clean = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length ? t : null;
};

// --- labels ---------------------------------------------------------------

/** All labels for a namespace, optionally narrowed to one scope, ordered by scope then ref. */
export async function listLabels(namespace: string, scope?: LabelScope): Promise<Label[]> {
  const { db } = await store();
  let query = db
    .selectFrom("openbao_ui_labels")
    .select(["namespace", "scope", "ref", "label", "description", "color", "env_group", "updated_at"])
    .where("namespace", "=", namespace);
  if (scope) query = query.where("scope", "=", scope);
  const rows = await query.execute();
  // Sorted here, not in SQL: collations differ between databases. pg returns BIGINT as a string.
  return rows
    .map((r) => ({ ...r, updated_at: Number(r.updated_at) }))
    .sort((a, b) => (a.scope === b.scope ? compare(a.ref, b.ref) : compare(a.scope, b.scope)));
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export type LabelInput = {
  namespace: string;
  scope: LabelScope;
  ref: string;
  label?: unknown;
  description?: unknown;
  color?: unknown;
  env_group?: unknown;
};

/**
 * Insert/update a label. If every field is empty the row is removed instead —
 * so "clear all fields + save" is how a user resets to the native name.
 * Returns the stored row, or null when it was cleared.
 */
export async function upsertLabel(input: LabelInput): Promise<Label | null> {
  const { db, dialect } = await store();
  const { namespace, scope, ref } = input;
  const id = rowId(namespace, scope, ref);
  const label = clean(input.label);
  const description = clean(input.description);
  const color = clean(input.color);
  const env_group = clean(input.env_group);

  if (!label && !description && !color && !env_group) {
    await db.deleteFrom("openbao_ui_labels").where("id", "=", id).execute();
    return null;
  }

  const row: Label = { namespace, scope, ref, label, description, color, env_group, updated_at: Date.now() };
  const set = { label, description, color, env_group, updated_at: row.updated_at };
  const insert = db.insertInto("openbao_ui_labels").values({ id, ...row });
  await (dialect === "mysql"
    ? insert.onDuplicateKeyUpdate(set)
    : insert.onConflict((oc) => oc.column("id").doUpdateSet(set))
  ).execute();
  return row;
}

// --- config ---------------------------------------------------------------

export async function getConfig<T = unknown>(key: string): Promise<T | null> {
  const { db } = await store();
  const row = await db.selectFrom("openbao_ui_config").select("json").where("id", "=", rowId(key)).executeTakeFirst();
  return row ? (JSON.parse(row.json) as T) : null;
}

export async function setConfig(key: string, value: unknown): Promise<void> {
  const { db, dialect } = await store();
  const set = { json: JSON.stringify(value), updated_at: Date.now() };
  const insert = db.insertInto("openbao_ui_config").values({ id: rowId(key), key, ...set });
  await (dialect === "mysql"
    ? insert.onDuplicateKeyUpdate(set)
    : insert.onConflict((oc) => oc.column("id").doUpdateSet(set))
  ).execute();
}

/**
 * Read, change and write one config row atomically, so two concurrent patches
 * (two operators saving settings at once) queue instead of overwriting each other.
 */
export async function updateConfig<T>(key: string, update: (current: T | null) => T): Promise<T> {
  const { db, dialect } = await store();
  const id = rowId(key);
  // Make sure the row exists so it can be locked. A "null" placeholder reads as
  // absent. Committed on its own: inside the transaction, InnoDB's shared lock on
  // a duplicate key deadlocks two patches that both upgrade it with FOR UPDATE.
  const placeholder = db.insertInto("openbao_ui_config").values({ id, key, json: "null", updated_at: 0 });
  await (dialect === "mysql" ? placeholder.ignore() : placeholder.onConflict((oc) => oc.column("id").doNothing())).execute();
  return db.transaction().execute(async (tx) => {
    // SQLite has no FOR UPDATE; its single connection already runs transactions one at a time.
    let read = tx.selectFrom("openbao_ui_config").select("json").where("id", "=", id);
    if (dialect !== "sqlite") read = read.forUpdate();
    const { json } = await read.executeTakeFirstOrThrow();
    const next = update(JSON.parse(json) as T | null);
    await tx
      .updateTable("openbao_ui_config")
      .set({ json: JSON.stringify(next), updated_at: Date.now() })
      .where("id", "=", id)
      .execute();
    return next;
  });
}
