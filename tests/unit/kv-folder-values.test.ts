import { describe, expect, it } from "vitest";

import { kvFolderValue, type KvSecret } from "@/lib/kv";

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

  it("returns the data once read, including an empty secret", () => {
    expect(kvFolderValue({ ...base, caps: ["read"], secret: secret({}) })).toEqual({
      status: "ok",
      data: {},
    });
    expect(kvFolderValue({ ...base, caps: ["root"], secret: secret({ A: "1" }) })).toEqual({
      status: "ok",
      data: { A: "1" },
    });
  });
});
