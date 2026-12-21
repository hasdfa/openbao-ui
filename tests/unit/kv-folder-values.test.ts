import { describe, expect, it } from "vitest";

import { kvFolderValue, type KvFolderValue, type KvSecret } from "@/lib/kv";
import {
  draftId,
  planWrites,
  settleEdits,
  withNewKeyValue,
  type Draft,
} from "@/lib/kv-drafts";

const base = { capsFailed: false, readFailed: false };
const secret = (data: Record<string, unknown>, version = 3): KvSecret => ({
  data,
  metadata: { version, created_time: "", deletion_time: "", destroyed: false, custom_metadata: null },
});

describe("kvFolderValue", () => {
  it("waits for the capability check before saying anything", () => {
    expect(kvFolderValue(base)).toEqual({ status: "loading" });
  });

  it("is denied when the token may list but not read", () => {
    expect(kvFolderValue({ ...base, caps: ["list"] })).toEqual({ status: "denied" });
    expect(kvFolderValue({ ...base, caps: [] })).toEqual({ status: "denied" });
  });

  it("is denied when deny sits beside read", () => {
    expect(kvFolderValue({ ...base, caps: ["read", "deny"] })).toEqual({ status: "denied" });
  });

  it("is denied when the read itself is refused after the check passed", () => {
    expect(
      kvFolderValue({ ...base, caps: ["read"], readFailed: true, readStatus: 403 }),
    ).toEqual({ status: "denied" });
  });

  it("reports a deleted current version, not an error", () => {
    expect(
      kvFolderValue({ ...base, caps: ["read"], readFailed: true, readStatus: 404 }),
    ).toEqual({ status: "deleted" });
  });

  it("reports other read failures and a failed capability check as errors", () => {
    expect(
      kvFolderValue({ ...base, caps: ["read"], readFailed: true, readStatus: 502 }),
    ).toEqual({ status: "error" });
    expect(kvFolderValue({ ...base, capsFailed: true })).toEqual({ status: "error" });
  });

  it("hides a cached value once the token may no longer read it", () => {
    expect(kvFolderValue({ ...base, caps: ["list"], secret: secret({ A: "1" }) })).toEqual({
      status: "denied",
    });
  });

  it("returns data with its version, editable only with update", () => {
    expect(kvFolderValue({ ...base, caps: ["read"], secret: secret({}) })).toEqual({
      status: "ok",
      data: {},
      version: 3,
      canEdit: false,
    });
    expect(
      kvFolderValue({ ...base, caps: ["read", "update"], secret: secret({ A: "1" }) }),
    ).toMatchObject({ canEdit: true, data: { A: "1" } });
  });
});

describe("planWrites", () => {
  const ok = (data: Record<string, unknown>, version = 3, canEdit = true): KvFolderValue => ({
    status: "ok",
    data,
    version,
    canEdit,
  });
  const values = {
    dev: { "app/config": ok({ PORT: "80", FLAGS: { a: true } }) },
    prod: { "app/config": ok({ PORT: "443" }, 7) },
  };
  const isV2 = (mount: string) => mount !== "legacy";

  it("merges staged values into the whole secret and pins the version read", () => {
    const { writes, errors } = planWrites({
      drafts: [{ mount: "dev", path: "app/config", key: "PORT", value: "8080", base: 3 }],
      newKeys: [],
      values,
      isV2,
    });
    expect(errors).toEqual([]);
    expect(writes).toEqual([
      {
        mount: "dev",
        v2: true,
        path: "app/config",
        data: { PORT: "8080", FLAGS: { a: true } },
        cas: 3,
      },
    ]);
  });

  it("adds a new key only to the environments that were filled in", () => {
    const { writes } = planWrites({
      drafts: [],
      newKeys: [{ id: "n1", path: "app/config", name: " HOST ", values: { prod: "db" } }],
      values,
      isV2,
    });
    expect(writes).toEqual([
      { mount: "prod", v2: true, path: "app/config", data: { PORT: "443", HOST: "db" }, cas: 7 },
    ]);
  });

  it("writes one version for several edits to one secret, and one per environment", () => {
    const { writes } = planWrites({
      drafts: [
        { mount: "dev", path: "app/config", key: "PORT", value: "1", base: 3 },
        { mount: "dev", path: "app/config", key: "HOST", value: "h", base: 3 },
        { mount: "prod", path: "app/config", key: "PORT", value: "2", base: 7 },
      ],
      newKeys: [],
      values,
      isV2,
    });
    expect(writes.map((w) => [w.mount, w.data, w.cas])).toEqual([
      ["dev", { PORT: "1", FLAGS: { a: true }, HOST: "h" }, 3],
      ["prod", { PORT: "2" }, 7],
    ]);
  });

  it("writes fields named like object internals as plain fields", () => {
    const { writes } = planWrites({
      drafts: [{ mount: "dev", path: "app/config", key: "__proto__", value: "x", base: 3 }],
      newKeys: [{ id: "n", path: "app/config", name: "constructor", values: { dev: "y" } }],
      values,
      isV2,
    });
    expect(Object.getOwnPropertyNames(writes[0].data).sort()).toEqual(
      ["FLAGS", "PORT", "__proto__", "constructor"].sort(),
    );
    expect(JSON.parse(JSON.stringify(writes[0].data)).constructor).toBe("y");
  });

  it("refuses a secret that changed since editing began", () => {
    const { writes, errors } = planWrites({
      drafts: [{ mount: "dev", path: "app/config", key: "PORT", value: "1", base: 2 }],
      newKeys: [],
      values,
      isV2,
    });
    expect(writes).toEqual([]);
    expect(errors[0].message).toMatch(/since you started editing/);
  });

  it("keeps a stored non-text value typed, and refuses text that is not JSON", () => {
    const flags = (value: string) =>
      planWrites({
        drafts: [{ mount: "dev", path: "app/config", key: "FLAGS", value, base: 3 }],
        newKeys: [],
        values,
        isV2,
      });
    expect(flags('{"a":false}').writes[0].data).toEqual({ PORT: "80", FLAGS: { a: false } });
    const bad = flags("off");
    expect(bad.writes).toEqual([]);
    expect(bad.errors[0].message).toMatch(/is not text/);
  });

  it("adds a key that one environment is missing as text", () => {
    const { writes } = planWrites({
      drafts: [{ mount: "prod", path: "app/config", key: "FLAGS", value: "x", base: 7 }],
      newKeys: [],
      values,
      isV2,
    });
    expect(writes[0].data).toEqual({ PORT: "443", FLAGS: "x" });
  });

  it("refuses unnamed, unfilled and duplicate new keys", () => {
    const { writes, errors } = planWrites({
      drafts: [],
      newKeys: [
        { id: "a", path: "app/config", name: "", values: { dev: "x" } },
        { id: "b", path: "app/config", name: "EMPTY", values: {} },
        { id: "c", path: "app/config", name: "PORT", values: { dev: "x" } },
      ],
      values,
      isV2,
    });
    expect(errors.map((e) => e.message)).toEqual([
      "A new field needs a name.",
      "EMPTY has no value in any environment yet.",
      "PORT already exists here.",
    ]);
    // nothing else was staged for dev, so nothing is written
    expect(writes.every((w) => !("x" in w.data))).toBe(true);
  });

  it("says a raw-mode new key has no value, without environments", () => {
    const { errors } = planWrites({
      drafts: [],
      newKeys: [{ id: "b", path: "app/config", name: "EMPTY", values: {} }],
      values,
      isV2,
      raw: true,
    });
    expect(errors.map((e) => e.message)).toEqual(["EMPTY has no value yet."]);
  });

  it("refuses a secret the token cannot write, and sends no cas on KV v1", () => {
    const readOnly = planWrites({
      drafts: [{ mount: "dev", path: "app/config", key: "PORT", value: "1", base: 3 }],
      newKeys: [],
      values: { dev: { "app/config": ok({ PORT: "80" }, 3, false) } },
      isV2,
    });
    expect(readOnly.writes).toEqual([]);
    expect(readOnly.errors).toHaveLength(1);

    const v1 = planWrites({
      drafts: [{ mount: "legacy", path: "cron", key: "A", value: "2", base: 1 }],
      newKeys: [],
      values: { legacy: { cron: ok({ A: "1" }, 1) } },
      isV2,
    });
    expect(v1.writes[0]).toMatchObject({ v2: false, cas: undefined, data: { A: "2" } });
  });
});

describe("settleEdits", () => {
  const draft = (mount: string, key: string, value: string): Draft => ({
    mount,
    path: "app/config",
    key,
    value,
    base: 1,
  });
  const byId = (...ds: Draft[]) =>
    Object.fromEntries(ds.map((d) => [draftId(d.mount, d.path, d.key), d]));

  it("drops what was written and keeps what failed", () => {
    const a = draft("dev", "A", "1");
    const b = draft("prod", "A", "1");
    const after = settleEdits(
      { drafts: byId(a, b), newKeys: [] },
      { drafts: [a, b], newKeys: [] },
      [{ mount: "prod", path: "app/config" }],
    );
    expect(Object.values(after.drafts)).toEqual([b]);
  });

  it("keeps an edit typed while the save was running, even to a written secret", () => {
    const sent = draft("dev", "A", "1");
    const retyped = draft("dev", "A", "2");
    const other = draft("dev", "B", "9");
    const after = settleEdits(
      { drafts: byId(retyped, other), newKeys: [] },
      { drafts: [sent], newKeys: [] },
      [],
    );
    expect(Object.values(after.drafts)).toEqual([retyped, other]);
  });

  it("keeps a new field for the environments that failed, and rows not yet sent", () => {
    const row = { id: "n1", path: "app/config", name: "HOST", values: { dev: "a", prod: "b" } };
    const blank = { id: "n2", path: "app/config", name: "", values: {} };
    const after = settleEdits(
      { drafts: {}, newKeys: [row, blank] },
      { drafts: [], newKeys: [row] },
      [{ mount: "prod", path: "app/config" }],
    );
    expect(after.newKeys).toEqual([{ ...row, values: { prod: "b" } }, blank]);
  });

  it("keeps a new field that was renamed or retyped while the save ran", () => {
    const sent = { id: "n1", path: "app/config", name: "HOST", values: { dev: "a" } };
    const renamed = { ...sent, name: "DATABASE_HOST" };
    expect(
      settleEdits({ drafts: {}, newKeys: [renamed] }, { drafts: [], newKeys: [sent] }, []).newKeys,
    ).toEqual([renamed]);
    const retyped = { ...sent, values: { dev: "ab" } };
    expect(
      settleEdits({ drafts: {}, newKeys: [retyped] }, { drafts: [], newKeys: [sent] }, []).newKeys,
    ).toEqual([retyped]);
  });
});

describe("withNewKeyValue", () => {
  it("drops an environment whose value was cleared, so no empty value lingers", () => {
    const row = { id: "n", path: "app/config", name: "HOST", values: { dev: "a" } };
    const typed = withNewKeyValue(row, "prod", "b");
    expect(typed.values).toEqual({ dev: "a", prod: "b" });
    expect(withNewKeyValue(typed, "prod", "").values).toEqual({ dev: "a" });
  });
});
