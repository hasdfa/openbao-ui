/**
 * Where the UI keeps its metadata (labels and config rows).
 *
 * Default: the embedded SQLite file in lib/db.ts. When UI_DB_URL is set, the same
 * two tables live in an external PostgreSQL or MySQL/MariaDB instead, so the UI
 * needs no writable filesystem. The driver is chosen by the URL scheme and loaded
 * only when configured; pending Drizzle migrations run on connect. Server-only.
 */
import { and, asc, eq, sql } from "drizzle-orm";

import * as sqlite from "@/lib/db";
import { clean, type Label, type LabelInput, type LabelScope } from "@/lib/db";
import { MIGRATIONS_TABLE, migrationsFolder } from "@/lib/schema/migrations";

export type { Label, LabelScope } from "@/lib/db";

type Store = {
  listLabels(namespace: string, scope?: LabelScope): Promise<Label[]>;
  putLabel(row: Label): Promise<void>;
  deleteLabel(namespace: string, scope: LabelScope, ref: string): Promise<void>;
  getConfigJson(key: string): Promise<string | null>;
  putConfigJson(key: string, json: string, updatedAt: number): Promise<void>;
};

export function externalStoreUrl(): string | null {
  return process.env.UI_DB_URL?.trim() || null;
}

async function postgresStore(url: string): Promise<Store> {
  const [{ Client, Pool }, { drizzle }, { migrate }, { labels, config }] = await Promise.all([
    import("pg"),
    import("drizzle-orm/node-postgres"),
    import("drizzle-orm/node-postgres/migrator"),
    import("@/lib/schema/pg"),
  ]);

  // Migrate on a dedicated connection. Drizzle always runs CREATE SCHEMA IF NOT
  // EXISTS for its bookkeeping schema, and Postgres checks the database-level
  // CREATE grant before it checks existence, so a user allowed to create tables
  // only in its own schema would fail. We point Drizzle at that schema, which
  // exists by definition, and skip the statement.
  const migrator = new Client({ connectionString: url });
  await migrator.connect();
  try {
    const { rows } = await migrator.query<{ schema: string | null }>("SELECT current_schema() AS schema");
    const schema = rows[0].schema;
    if (!schema) throw new Error("UI_DB_URL: no schema on the search_path exists");
    const query = migrator.query.bind(migrator);
    migrator.query = ((q: string | { text: string }, ...rest: unknown[]) =>
      (typeof q === "string" ? q : q.text).trimStart().startsWith("CREATE SCHEMA IF NOT EXISTS")
        ? Promise.resolve({ rows: [], rowCount: 0 })
        : (query as (...args: unknown[]) => unknown)(q, ...rest)) as typeof migrator.query;
    await migrate(drizzle({ client: migrator }), {
      migrationsFolder: migrationsFolder("pg"),
      migrationsTable: MIGRATIONS_TABLE,
      migrationsSchema: schema,
    });
  } finally {
    await migrator.end().catch(() => {});
  }

  const pool = new Pool({ connectionString: url, max: 5 });
  const db = drizzle({ client: pool });
  const key = (namespace: string, scope: LabelScope, ref: string) =>
    and(eq(labels.namespace, namespace), eq(labels.scope, scope), eq(labels.ref, ref));
  // COLLATE "C" keeps SQLite's byte order regardless of the database locale.
  const byteOrder = (column: typeof labels.ref | typeof labels.scope) => sql`${column} COLLATE "C"`;
  return {
    async listLabels(namespace, scope) {
      const rows = scope
        ? await db.select().from(labels).where(and(eq(labels.namespace, namespace), eq(labels.scope, scope))).orderBy(byteOrder(labels.ref))
        : await db.select().from(labels).where(eq(labels.namespace, namespace)).orderBy(byteOrder(labels.scope), byteOrder(labels.ref));
      return rows as Label[];
    },
    async putLabel(row) {
      const { label, description, color, env_group, updated_at } = row;
      await db.insert(labels).values(row).onConflictDoUpdate({
        target: [labels.namespace, labels.scope, labels.ref],
        set: { label, description, color, env_group, updated_at },
      });
    },
    async deleteLabel(namespace, scope, ref) {
      await db.delete(labels).where(key(namespace, scope, ref));
    },
    async getConfigJson(k) {
      const [row] = await db.select({ json: config.json }).from(config).where(eq(config.key, k));
      return row?.json ?? null;
    },
    async putConfigJson(k, json, updated_at) {
      await db.insert(config).values({ key: k, json, updated_at })
        .onConflictDoUpdate({ target: config.key, set: { json, updated_at } });
    },
  };
}

async function mysqlStore(url: string): Promise<Store> {
  const [mysql, { drizzle }, { migrate }, { labels, config }] = await Promise.all([
    import("mysql2/promise"),
    import("drizzle-orm/mysql2"),
    import("drizzle-orm/mysql2/migrator"),
    import("@/lib/schema/mysql"),
  ]);
  const pool = mysql.createPool({ uri: url, connectionLimit: 5 });
  try {
    const db = drizzle({ client: pool });
    await migrate(db, { migrationsFolder: migrationsFolder("mysql"), migrationsTable: MIGRATIONS_TABLE });
    const key = (namespace: string, scope: LabelScope, ref: string) =>
      and(eq(labels.namespace, namespace), eq(labels.scope, scope), eq(labels.ref, ref));
    return {
      async listLabels(namespace, scope) {
        // The tables use utf8mb4_bin, so this is byte order like SQLite.
        const rows = scope
          ? await db.select().from(labels).where(and(eq(labels.namespace, namespace), eq(labels.scope, scope))).orderBy(asc(labels.ref))
          : await db.select().from(labels).where(eq(labels.namespace, namespace)).orderBy(asc(labels.scope), asc(labels.ref));
        return rows as Label[];
      },
      async putLabel(row) {
        const { label, description, color, env_group, updated_at } = row;
        await db.insert(labels).values(row).onDuplicateKeyUpdate({ set: { label, description, color, env_group, updated_at } });
      },
      async deleteLabel(namespace, scope, ref) {
        await db.delete(labels).where(key(namespace, scope, ref));
      },
      async getConfigJson(k) {
        const [row] = await db.select({ json: config.json }).from(config).where(eq(config.key, k));
        return row?.json ?? null;
      },
      async putConfigJson(k, json, updated_at) {
        await db.insert(config).values({ key: k, json, updated_at }).onDuplicateKeyUpdate({ set: { json, updated_at } });
      },
    };
  } catch (err) {
    await pool.end().catch(() => {});
    throw err;
  }
}

function openStore(url: string): Promise<Store> {
  const scheme = url.slice(0, url.indexOf(":")).toLowerCase();
  if (scheme === "postgres" || scheme === "postgresql") return postgresStore(url);
  if (scheme === "mysql" || scheme === "mariadb") return mysqlStore(url.replace(/^mariadb:/i, "mysql:"));
  // Never echo the URL: it usually carries a password.
  return Promise.reject(new Error(`UI_DB_URL: unsupported scheme "${scheme}" (use postgres or mysql)`));
}

let _store: Promise<Store> | null = null;

function store(url: string): Promise<Store> {
  // Forget a failed connect so the next request retries instead of failing forever.
  _store ??= openStore(url).catch((err) => {
    _store = null;
    throw err;
  });
  return _store;
}

export async function listLabels(namespace: string, scope?: LabelScope): Promise<Label[]> {
  const url = externalStoreUrl();
  return url ? (await store(url)).listLabels(namespace, scope) : sqlite.listLabels(namespace, scope);
}

/** Same contract as lib/db.ts upsertLabel: all-empty fields delete the row. */
export async function upsertLabel(input: LabelInput): Promise<Label | null> {
  const url = externalStoreUrl();
  if (!url) return sqlite.upsertLabel(input);
  const s = await store(url);
  const { namespace, scope, ref } = input;
  const row: Label = {
    namespace,
    scope,
    ref,
    label: clean(input.label),
    description: clean(input.description),
    color: clean(input.color),
    env_group: clean(input.env_group),
    updated_at: Date.now(),
  };
  if (!row.label && !row.description && !row.color && !row.env_group) {
    await s.deleteLabel(namespace, scope, ref);
    return null;
  }
  await s.putLabel(row);
  return row;
}

export async function getConfig<T = unknown>(key: string): Promise<T | null> {
  const url = externalStoreUrl();
  if (!url) return sqlite.getConfig<T>(key);
  const json = await (await store(url)).getConfigJson(key);
  return json === null ? null : (JSON.parse(json) as T);
}

export async function setConfig(key: string, value: unknown): Promise<void> {
  const url = externalStoreUrl();
  if (!url) return sqlite.setConfig(key, value);
  await (await store(url)).putConfigJson(key, JSON.stringify(value), Date.now());
}
