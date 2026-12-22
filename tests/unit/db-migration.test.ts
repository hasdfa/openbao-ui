import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it } from "vitest";

import { __closeDb, getConfig, listLabels, updateConfig } from "@/lib/db";
import { migrations } from "@/lib/migrations";

/**
 * The v1 store had no version marker: user_version stayed 0 and the scope
 * column held 'application'. Fixtures are built with a raw connection so the
 * module under test still sees a genuine pre-migration file on first open.
 */
function seedV1(file: string, rows: { labels?: unknown[][]; config?: [string, string][] } = {}) {
  const d = new DatabaseSync(file);
  d.exec(`
    CREATE TABLE labels (
      namespace   TEXT NOT NULL,
      scope       TEXT NOT NULL,
      ref         TEXT NOT NULL,
      label       TEXT,
      description TEXT,
      color       TEXT,
      env_group   TEXT,
      updated_at  INTEGER NOT NULL,
      PRIMARY KEY (namespace, scope, ref)
    );
    CREATE TABLE config (
      key        TEXT PRIMARY KEY,
      json       TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  const label = d.prepare(
    "INSERT INTO labels (namespace, scope, ref, label, description, color, env_group, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  );
  for (const r of rows.labels ?? []) label.run(...(r as never[]));
  const cfg = d.prepare("INSERT INTO config (key, json, updated_at) VALUES (?, ?, ?)");
  for (const [k, j] of rows.config ?? []) cfg.run(k, j, 1000);
  d.close();
}

/** Read a file directly, bypassing the module's connection and its migration. */
function raw<T>(file: string, fn: (d: DatabaseSync) => T): T {
  const d = new DatabaseSync(file);
  try {
    return fn(d);
  } finally {
    d.close();
  }
}

const CRED = JSON.stringify([
  {
    app: "api",
    level: "viewer",
    env: { kind: "mounts", mounts: ["prod"] },
    mount: "approle",
    ttl: "1h",
    paths: ["api/*"],
    roles: [{ env: "prod", role: "api-prod-x", policy: "api-read" }],
    createdAt: 7,
  },
]);

let dir: string;

/** Each case needs its own file: the migration runs once per database. */
function freshDir(): string {
  dir = mkdtempSync(join(tmpdir(), "ui-db-mig-"));
  process.env.UI_DB_PATH = join(dir, "ui.db");
  return join(dir, "ui.db");
}

afterEach(async () => {
  await __closeDb();
  rmSync(dir, { recursive: true, force: true });
});

describe("schema migration v1 -> v2", () => {
  it("stamps a brand-new store at v2 without emitting a backup", async () => {
    const file = freshDir();
    expect(await listLabels("")).toEqual([]); // opens + migrates

    expect(raw(file, (d) => (d.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)).toBe(2);
    expect(readdirSync(dir).filter((f) => f.includes(".bak"))).toHaveLength(0);
  });

  it("renames the application scope and leaves other scopes alone", async () => {
    const file = freshDir();
    seedV1(file, {
      labels: [
        ["", "application", "backend", "Backend", null, "emerald", null, 5],
        ["", "environment", "prod/", "Production", null, null, "prod", 5],
        ["", "workspace", "team-a", "Team A", null, null, null, 5],
      ],
    });

    expect(await listLabels("", "project")).toMatchObject([{ ref: "backend", label: "Backend" }]);
    expect(await listLabels("", "environment")).toHaveLength(1);
    expect(await listLabels("", "workspace")).toHaveLength(1);
  });

  it("renames the credential key and its app field, preserving every other field", async () => {
    const file = freshDir();
    seedV1(file, {
      config: [
        ["app-credentials::team-a", CRED],
        ["access-roles::team-a", JSON.stringify([{ name: "r", level: "viewer" }])],
      ],
    });

    const creds = await getConfig<Record<string, unknown>[]>("project-credentials::team-a");
    expect(creds?.[0]).toEqual({
      project: "api",
      level: "viewer",
      env: { kind: "mounts", mounts: ["prod"] },
      mount: "approle",
      ttl: "1h",
      paths: ["api/*"],
      roles: [{ env: "prod", role: "api-prod-x", policy: "api-read" }],
      createdAt: 7,
    });
    expect(await getConfig("app-credentials::team-a")).toBeNull();
    // untouched: AccessRole keys on `name`, it has no app field
    expect(await getConfig<unknown[]>("access-roles::team-a")).toEqual([{ name: "r", level: "viewer" }]);
    // the rename must not pose as an operator edit
    expect(raw(file, (d) => d.prepare("SELECT updated_at FROM openbao_ui_config WHERE key = ?").get("project-credentials::team-a"))).toMatchObject({ updated_at: 1000 });
  });

  it("writes a backup that still reads as v1", async () => {
    const file = freshDir();
    seedV1(file, {
      labels: [["", "application", "backend", "Backend", null, null, null, 5]],
      config: [["app-credentials::", CRED]],
    });
    await listLabels("");

    const bak = `${file}.pre-v2.bak`;
    expect(raw(bak, (d) => (d.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)).toBe(0);
    expect(raw(bak, (d) => d.prepare("SELECT scope FROM labels").get())).toMatchObject({ scope: "application" });
    expect(raw(bak, (d) => d.prepare("SELECT count(*) AS n FROM config WHERE key = 'app-credentials::'").get())).toMatchObject({ n: 1 });
  });

  it("renames the root namespace's key, whose suffix is empty", async () => {
    const file = freshDir();
    seedV1(file, { config: [["app-credentials::", CRED]] });

    expect((await getConfig<Record<string, unknown>[]>("project-credentials::"))?.[0]).toMatchObject({ project: "api" });
    expect(await getConfig("app-credentials::")).toBeNull();
  });

  it("rewrites a namespace containing the prefix and a LIKE wildcard exactly once", async () => {
    const file = freshDir();
    seedV1(file, { config: [["app-credentials::odd%app-credentials::x", CRED]] });

    expect(await getConfig("project-credentials::odd%app-credentials::x")).not.toBeNull();
    expect(await getConfig("app-credentials::odd%app-credentials::x")).toBeNull();
  });

  it("is idempotent across reopens", async () => {
    const file = freshDir();
    seedV1(file, { labels: [["", "application", "backend", "B", null, null, null, 5]] });
    await listLabels("");
    await __closeDb();
    await listLabels("");

    expect(readdirSync(dir).filter((f) => f.includes(".bak")).sort()).toEqual([
      "ui.db.pre-0002_adopt_legacy_sqlite_tables.bak",
      "ui.db.pre-v2.bak",
    ]);
    expect(await listLabels("", "project")).toHaveLength(1);
  });

  it.each([
    ["unparseable JSON", "{not json"],
    ["a non-array payload", JSON.stringify({ creds: [] })],
  ])("aborts and rolls back on %s, changing nothing", async (_label, json) => {
    const file = freshDir();
    seedV1(file, {
      labels: [["", "application", "backend", "B", null, null, null, 5]],
      config: [["app-credentials::x", json]],
    });

    await expect(listLabels("")).rejects.toThrow(/refusing to migrate/);
    expect(raw(file, (d) => (d.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)).toBe(0);
    expect(raw(file, (d) => d.prepare("SELECT scope FROM labels").get())).toMatchObject({ scope: "application" });
    expect(raw(file, (d) => d.prepare("SELECT count(*) AS n FROM config WHERE key = 'app-credentials::x'").get())).toMatchObject({ n: 1 });
  });

  it("aborts when the destination key already exists", async () => {
    const file = freshDir();
    seedV1(file, {
      config: [
        ["app-credentials::a", CRED],
        ["project-credentials::a", CRED],
      ],
    });

    await expect(listLabels("")).rejects.toThrow(/rolled back/);
    expect(raw(file, (d) => (d.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)).toBe(0);
  });

  it("aborts when a project-scoped label already occupies the primary key", async () => {
    const file = freshDir();
    seedV1(file, {
      labels: [
        ["ns", "application", "x", "Old", null, null, null, 5],
        ["ns", "project", "x", "New", null, null, null, 5],
      ],
    });

    await expect(listLabels("ns")).rejects.toThrow(/rolled back/);
    expect(raw(file, (d) => d.prepare("SELECT count(*) AS n FROM labels WHERE scope = 'application'").get())).toMatchObject({ n: 1 });
  });

  it("recovers once the offending row is fixed, caching no broken state", async () => {
    const file = freshDir();
    seedV1(file, {
      labels: [["", "application", "backend", "B", null, null, null, 5]],
      config: [["app-credentials::x", "{not json"]],
    });

    await expect(listLabels("")).rejects.toThrow(/refusing to migrate/);
    raw(file, (d) =>
      d.prepare("UPDATE config SET json = ? WHERE key = ?").run(CRED, "app-credentials::x"),
    );
    await __closeDb();

    // the retry must migrate cleanly rather than trip over a half-open handle
    expect(await listLabels("", "project")).toHaveLength(1);
    expect((await getConfig<Record<string, unknown>[]>("project-credentials::x"))?.[0]).toMatchObject({
      project: "api",
    });
  });

  it("keeps a single backup however many times a failing migration is retried", async () => {
    const file = freshDir();
    seedV1(file, {
      labels: [["", "application", "backend", "B", null, null, null, 5]],
      config: [["app-credentials::x", "{not json"]],
    });

    for (let i = 0; i < 3; i++) {
      await expect(listLabels("")).rejects.toThrow(/refusing to migrate/);
      await __closeDb();
    }

    expect(readdirSync(dir).filter((f) => f.includes(".bak"))).toEqual(["ui.db.pre-v2.bak"]);
    expect(raw(`${file}.pre-v2.bak`, (d) => d.prepare("SELECT scope FROM labels").get())).toMatchObject({ scope: "application" });
  });

  it("passes through entries that are already v2 or are not objects", async () => {
    const file = freshDir();
    seedV1(file, {
      config: [["app-credentials::x", JSON.stringify([{ project: "done" }, null, "odd"])]],
    });

    expect(await getConfig<unknown[]>("project-credentials::x")).toEqual([{ project: "done" }, null, "odd"]);
  });

  it("takes no backup for an in-memory store", async () => {
    freshDir();
    process.env.UI_DB_PATH = ":memory:";
    expect(await listLabels("")).toEqual([]);

    expect(readdirSync(process.cwd()).filter((f) => f.startsWith(":memory:"))).toHaveLength(0);
  });
});

describe("Kysely migrations", () => {
  const applied = (file: string) =>
    raw(file, (d) => d.prepare("SELECT name FROM openbao_ui_migrations ORDER BY name").all().map((r) => r.name));
  const tables = (file: string) =>
    raw(file, (d) => d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('labels', 'config')").all());

  it("moves a v2 store's rows into the new tables and keeps a backup of the old ones", async () => {
    const file = freshDir();
    seedV1(file, { labels: [["", "project", "api", "API", null, null, null, 1]], config: [["ui", '{"a":1}']] });
    raw(file, (d) => d.exec("PRAGMA user_version = 2"));
    expect(await listLabels("", "project")).toMatchObject([{ ref: "api", label: "API", updated_at: 1 }]);
    expect(await getConfig("ui")).toEqual({ a: 1 });
    expect(applied(file)).toEqual(Object.keys(migrations).sort());
    expect(tables(file)).toEqual([]);
    expect(readdirSync(dir).filter((f) => f.endsWith(".bak"))).toEqual(["ui.db.pre-0002_adopt_legacy_sqlite_tables.bak"]);
    expect(tables(`${file}.pre-0002_adopt_legacy_sqlite_tables.bak`)).toHaveLength(2);
  });

  it("lists every migration file under its own name", () => {
    const files = readdirSync(join(process.cwd(), "lib", "migrations")).filter((f) => /^\d/.test(f));
    expect(Object.keys(migrations)).toEqual(files.map((f) => f.replace(/\.ts$/, "")).sort());
  });

  it("records each migration once across reopens", async () => {
    const file = freshDir();
    await listLabels("");
    await __closeDb();
    await listLabels("");
    expect(applied(file)).toEqual(Object.keys(migrations).sort());
    expect(raw(file, (d) => d.prepare("PRAGMA user_version").get())).toEqual({ user_version: 2 });
  });

  it("serializes concurrent config patches instead of losing one", async () => {
    freshDir();
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => updateConfig<Record<string, number>>("ui", (c) => ({ ...c, [`k${i}`]: i }))),
    );
    expect(Object.keys((await getConfig<Record<string, number>>("ui")) ?? {})).toHaveLength(20);
  });
});
