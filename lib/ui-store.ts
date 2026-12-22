/**
 * Where the UI keeps its metadata (labels and config rows).
 *
 * Default: the embedded SQLite file in lib/db.ts. When UI_DB_URL is set, the same
 * two tables live in an external PostgreSQL, MySQL/MariaDB or MongoDB instead, so
 * the UI needs no writable filesystem. The driver is chosen by the URL scheme and
 * loaded only when configured. Server-only.
 */
import * as sqlite from "@/lib/db";
import { clean, type Label, type LabelInput, type LabelScope } from "@/lib/db";

export type { Label, LabelScope } from "@/lib/db";

type Store = {
  listLabels(namespace: string, scope?: LabelScope): Promise<Label[]>;
  putLabel(row: Label): Promise<void>;
  deleteLabel(namespace: string, scope: LabelScope, ref: string): Promise<void>;
  getConfigJson(key: string): Promise<string | null>;
  putConfigJson(key: string, json: string, updatedAt: number): Promise<void>;
};

// Prefixed so the tables can share a database with other applications.
const LABELS = "openbao_ui_labels";
const CONFIG = "openbao_ui_config";

export function externalStoreUrl(): string | null {
  return process.env.UI_DB_URL?.trim() || null;
}

const toLabel = (r: Record<string, unknown>): Label => ({
  namespace: String(r.namespace),
  scope: r.scope as LabelScope,
  ref: String(r.ref),
  label: (r.label as string | null) ?? null,
  description: (r.description as string | null) ?? null,
  color: (r.color as string | null) ?? null,
  env_group: (r.env_group as string | null) ?? null,
  // pg returns BIGINT as a string.
  updated_at: Number(r.updated_at),
});

async function postgresStore(url: string): Promise<Store> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: url, max: 5 });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${LABELS} (
      namespace TEXT NOT NULL, scope TEXT NOT NULL, ref TEXT NOT NULL,
      label TEXT, description TEXT, color TEXT, env_group TEXT,
      updated_at BIGINT NOT NULL,
      PRIMARY KEY (namespace, scope, ref)
    );
    CREATE TABLE IF NOT EXISTS ${CONFIG} (
      key TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at BIGINT NOT NULL
    );
  `);
  // COLLATE "C" keeps SQLite's byte order regardless of the database locale.
  return {
    async listLabels(namespace, scope) {
      const { rows } = scope
        ? await pool.query(`SELECT * FROM ${LABELS} WHERE namespace = $1 AND scope = $2 ORDER BY ref COLLATE "C"`, [namespace, scope])
        : await pool.query(`SELECT * FROM ${LABELS} WHERE namespace = $1 ORDER BY scope, ref COLLATE "C"`, [namespace]);
      return rows.map(toLabel);
    },
    async putLabel(l) {
      await pool.query(
        `INSERT INTO ${LABELS} (namespace, scope, ref, label, description, color, env_group, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (namespace, scope, ref) DO UPDATE SET
           label = excluded.label, description = excluded.description, color = excluded.color,
           env_group = excluded.env_group, updated_at = excluded.updated_at`,
        [l.namespace, l.scope, l.ref, l.label, l.description, l.color, l.env_group, l.updated_at],
      );
    },
    async deleteLabel(namespace, scope, ref) {
      await pool.query(`DELETE FROM ${LABELS} WHERE namespace = $1 AND scope = $2 AND ref = $3`, [namespace, scope, ref]);
    },
    async getConfigJson(key) {
      const { rows } = await pool.query(`SELECT json FROM ${CONFIG} WHERE key = $1`, [key]);
      return rows[0]?.json ?? null;
    },
    async putConfigJson(key, json, updatedAt) {
      await pool.query(
        `INSERT INTO ${CONFIG} (key, json, updated_at) VALUES ($1, $2, $3)
         ON CONFLICT (key) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`,
        [key, json, updatedAt],
      );
    },
  };
}

async function mysqlStore(url: string): Promise<Store> {
  const mysql = await import("mysql2/promise");
  const pool = mysql.createPool({ uri: url, connectionLimit: 5 });
  // utf8mb4_bin: case-sensitive keys, like SQLite. Key lengths stay under InnoDB's
  // 3072-byte index limit.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${LABELS} (
      namespace VARCHAR(255) NOT NULL, scope VARCHAR(32) NOT NULL, ref VARCHAR(400) NOT NULL,
      label TEXT, description TEXT, color TEXT, env_group TEXT,
      updated_at BIGINT NOT NULL,
      PRIMARY KEY (namespace, scope, ref)
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${CONFIG} (
      \`key\` VARCHAR(700) NOT NULL PRIMARY KEY, json MEDIUMTEXT NOT NULL, updated_at BIGINT NOT NULL
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`);
  return {
    async listLabels(namespace, scope) {
      const [rows] = scope
        ? await pool.query(`SELECT * FROM ${LABELS} WHERE namespace = ? AND scope = ? ORDER BY ref`, [namespace, scope])
        : await pool.query(`SELECT * FROM ${LABELS} WHERE namespace = ? ORDER BY scope, ref`, [namespace]);
      return (rows as Record<string, unknown>[]).map(toLabel);
    },
    async putLabel(l) {
      // VALUES() rather than a row alias, so MariaDB works too.
      await pool.query(
        `INSERT INTO ${LABELS} (namespace, scope, ref, label, description, color, env_group, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE label = VALUES(label), description = VALUES(description),
           color = VALUES(color), env_group = VALUES(env_group), updated_at = VALUES(updated_at)`,
        [l.namespace, l.scope, l.ref, l.label, l.description, l.color, l.env_group, l.updated_at],
      );
    },
    async deleteLabel(namespace, scope, ref) {
      await pool.query(`DELETE FROM ${LABELS} WHERE namespace = ? AND scope = ? AND ref = ?`, [namespace, scope, ref]);
    },
    async getConfigJson(key) {
      const [rows] = await pool.query(`SELECT json FROM ${CONFIG} WHERE \`key\` = ?`, [key]);
      return (rows as { json: string }[])[0]?.json ?? null;
    },
    async putConfigJson(key, json, updatedAt) {
      await pool.query(
        `INSERT INTO ${CONFIG} (\`key\`, json, updated_at) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE json = VALUES(json), updated_at = VALUES(updated_at)`,
        [key, json, updatedAt],
      );
    },
  };
}

async function mongoStore(url: string): Promise<Store> {
  const { MongoClient } = await import("mongodb");
  const client = await new MongoClient(url, { maxPoolSize: 5 }).connect();
  // The database named in the URL path; the driver defaults to "test" without one.
  const db = client.db();
  const labels = db.collection<Label>(LABELS);
  const config = db.collection<{ _id: string; json: string; updated_at: number }>(CONFIG);
  await labels.createIndex({ namespace: 1, scope: 1, ref: 1 }, { unique: true });
  const noId = { projection: { _id: 0 } };
  return {
    async listLabels(namespace, scope) {
      const filter = scope ? { namespace, scope } : { namespace };
      const sort: Record<string, 1> = scope ? { ref: 1 } : { scope: 1, ref: 1 };
      return (await labels.find(filter, noId).sort(sort).toArray()).map(toLabel);
    },
    async putLabel(l) {
      const { namespace, scope, ref } = l;
      await labels.replaceOne({ namespace, scope, ref }, l, { upsert: true });
    },
    async deleteLabel(namespace, scope, ref) {
      await labels.deleteOne({ namespace, scope, ref });
    },
    async getConfigJson(key) {
      return (await config.findOne({ _id: key }))?.json ?? null;
    },
    async putConfigJson(key, json, updatedAt) {
      await config.replaceOne({ _id: key }, { json, updated_at: updatedAt }, { upsert: true });
    },
  };
}

function openStore(url: string): Promise<Store> {
  const scheme = url.slice(0, url.indexOf(":")).toLowerCase();
  if (scheme === "postgres" || scheme === "postgresql") return postgresStore(url);
  if (scheme === "mysql" || scheme === "mariadb") return mysqlStore(url.replace(/^mariadb:/i, "mysql:"));
  if (scheme === "mongodb" || scheme === "mongodb+srv") return mongoStore(url);
  // Never echo the URL: it usually carries a password.
  return Promise.reject(new Error(`UI_DB_URL: unsupported scheme "${scheme}" (use postgres, mysql or mongodb)`));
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
