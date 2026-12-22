import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ token: vi.fn(), lookup: vi.fn(), capabilities: vi.fn() }));
vi.mock("@/lib/session", () => ({ getToken: mocks.token }));
vi.mock("@/lib/openbao", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/openbao")>(),
  openbao: { lookupSelf: mocks.lookup, capabilitiesSelf: mocks.capabilities },
}));

import { POST } from "@/app/api/ui-db/export/route";
import { __closeDb, setConfig } from "@/lib/db";
import { OpenBaoRequestError } from "@/lib/openbao";

let dir: string;
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "ui-db-export-test-"));
  process.env.UI_DB_PATH = join(dir, "ui.db");
  await setConfig("branding", { name: "kept" });
});
afterAll(async () => {
  await __closeDb();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  vi.resetAllMocks();
  mocks.lookup.mockResolvedValue({ data: { namespace_path: "" } });
  mocks.capabilities.mockResolvedValue({ data: { "sys/storage/raft/snapshot": ["read"] } });
});

const post = (headers: Record<string, string> = {}) =>
  POST(new Request("http://localhost/ui2/api/ui-db/export", { method: "POST", headers }));

describe("ui.db export", () => {
  it("returns a consistent SQLite copy to a token that can take Raft snapshots", async () => {
    const res = await post({ "x-vault-token": "backup-token" });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-type")).toBe("application/vnd.sqlite3");
    expect(mocks.lookup).toHaveBeenCalledWith("backup-token");
    const file = join(dir, "copy.db");
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    const copy = new DatabaseSync(file, { readOnly: true });
    const row = copy.prepare("SELECT json FROM openbao_ui_config WHERE key = 'branding'").get() as { json: string };
    copy.close();
    expect(JSON.parse(row.json)).toEqual({ name: "kept" });
  });

  it("answers 409 when the UI stores its data in an external database", async () => {
    vi.stubEnv("UI_DB_URL", "postgres://example/ui");
    try {
      expect((await post({ "x-vault-token": "backup-token" })).status).toBe(409);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("uses the session cookie from the same site", async () => {
    mocks.token.mockResolvedValue("session-token");
    expect((await post({ "sec-fetch-site": "same-origin" })).status).toBe(200);
    expect(mocks.lookup).toHaveBeenCalledWith("session-token");
  });

  it("refuses a cross-site request that relies on the cookie", async () => {
    mocks.token.mockResolvedValue("session-token");
    expect((await post({ "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect(mocks.lookup).not.toHaveBeenCalled();
  });

  it("requires a token", async () => {
    mocks.token.mockResolvedValue(undefined);
    expect((await post()).status).toBe(401);
  });

  it("refuses tokens without snapshot read and child-namespace tokens with 403", async () => {
    mocks.capabilities.mockResolvedValueOnce({ data: { "sys/storage/raft/snapshot": ["deny"] } });
    expect((await post({ "x-vault-token": "t" })).status).toBe(403);
    mocks.lookup.mockResolvedValueOnce({ data: { namespace_path: "team/" } });
    expect((await post({ "x-vault-token": "t" })).status).toBe(403);
  });

  it.each([401, 403])("answers 401 when lookup-self fails with %i (invalid token)", async (status) => {
    mocks.lookup.mockRejectedValueOnce(new OpenBaoRequestError(status, ["permission denied"]));
    expect((await post({ "x-vault-token": "t" })).status).toBe(401);
    expect(mocks.capabilities).not.toHaveBeenCalled();
  });

  it.each(["root", "sudo"])("allows the %s capability", async (cap) => {
    mocks.capabilities.mockResolvedValueOnce({ data: { "sys/storage/raft/snapshot": [cap] } });
    expect((await post({ "x-vault-token": "t" })).status).toBe(200);
  });

  it("accepts the single-path capabilities shape", async () => {
    mocks.capabilities.mockResolvedValueOnce({ data: { capabilities: ["read"] } });
    expect((await post({ "x-vault-token": "t" })).status).toBe(200);
  });

  it("falls back to the cookie for a blank token header and refuses it cross-site", async () => {
    mocks.token.mockResolvedValue("session-token");
    const res = await post({ "x-vault-token": "   ", "sec-fetch-site": "cross-site" });
    expect(res.status).toBe(403);
    expect(mocks.lookup).not.toHaveBeenCalled();
  });

  it("allows a header token on a cross-site request", async () => {
    expect((await post({ "x-vault-token": "t", "sec-fetch-site": "cross-site" })).status).toBe(200);
  });

  it("reports an unreachable OpenBao as 502", async () => {
    mocks.lookup.mockRejectedValueOnce(new Error("connect ECONNREFUSED"));
    expect((await post({ "x-vault-token": "t" })).status).toBe(502);
  });
});
