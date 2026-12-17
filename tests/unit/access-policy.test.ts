import { describe, expect, it } from "vitest";

import { buildAccessPolicy, supportsListFilter } from "@/lib/access-policy";

describe("buildAccessPolicy", () => {
  it("grants the selected paths across mount-per-env targets (editor)", () => {
    const hcl = buildAccessPolicy({
      envs: [{ mount: "prod" }, { mount: "dev" }],
      level: "editor",
      paths: ["payments/*"],
    });
    expect(hcl).toContain('path "prod/data/payments/*"');
    expect(hcl).toContain('path "dev/data/payments/*"');
    expect(hcl).toContain('path "prod/metadata/payments/*"');
    // editor data caps include write/delete; metadata stays read/list
    expect(hcl).toContain('create", "read", "update", "delete", "list"');
  });

  it("supports the single-mount + env-folder layout", () => {
    const hcl = buildAccessPolicy({
      envs: [{ mount: "secret", envPath: "prod" }],
      level: "viewer",
      paths: ["payments/*"],
    });
    expect(hcl).toContain('path "secret/data/prod/payments/*"');
    expect(hcl).toContain('path "secret/metadata/prod/payments/*"');
    // viewer is read-only
    expect(hcl).not.toContain("update");
  });

  it("mixes a folder path and a single shared secret path (read-only)", () => {
    const hcl = buildAccessPolicy({
      envs: [{ mount: "prod" }],
      level: "viewer",
      paths: ["backend/*", "shared/stripe/config"],
    });
    expect(hcl).toContain('path "prod/data/backend/*"');
    expect(hcl).toContain('path "prod/data/shared/stripe/config"');
    expect(hcl).toContain('path "prod/metadata/shared/stripe/config"');
    // viewer keeps read,list on data
    expect(hcl).toMatch(/path "prod\/data\/backend\/\*" \{\s*capabilities = \["read", "list"\]/);
  });

  it("grants the whole environment when no paths are given", () => {
    const hcl = buildAccessPolicy({ envs: [{ mount: "prod" }], level: "editor" });
    expect(hcl).toContain('path "prod/data/*"');
    expect(hcl).toContain('path "prod/metadata/*"');
  });

  it("admin adds sudo on data", () => {
    const hcl = buildAccessPolicy({ envs: [{ mount: "prod" }], level: "admin", paths: ["x/*"] });
    expect(hcl).toContain('"sudo"');
  });

  it.each(["é", "\"", "", "   ", "foo?bar", "../other", "a//b"])("rejects invalid explicit path %j", (path) => {
    expect(() => buildAccessPolicy({ envs: [{ mount: "prod" }], level: "viewer", paths: [path] })).toThrow();
  });

  it("rejects mixed valid and invalid paths instead of silently dropping one", () => {
    expect(() => buildAccessPolicy({ envs: [{ mount: "prod" }], level: "viewer", paths: ["app/*", "é"] })).toThrow();
  });

  it.each([{ mount: "prod space" }, { mount: "" }, { mount: "secret", envPath: "é" }])("rejects altered environment identities", (env) => {
    expect(() => buildAccessPolicy({ envs: [env], level: "viewer", paths: ["*"] })).toThrow();
  });

  it("de-duplicates and normalizes slashes", () => {
    const hcl = buildAccessPolicy({
      envs: [{ mount: "/prod/" }, { mount: "prod" }],
      level: "viewer",
      paths: ["/payments/*"],
    });
    expect(hcl.match(/path "prod\/data\/payments\/\*"/g)?.length).toBe(1);
    expect(hcl).not.toContain("//");
  });

  it("grants a filtered list on each mount root when listRoots is set", () => {
    const hcl = buildAccessPolicy({
      envs: [{ mount: "prod" }, { mount: "dev" }],
      level: "viewer",
      paths: ["payments/*", "payments/*"],
      listRoots: true,
    });
    const block = (mount: string) =>
      `path "${mount}/metadata" {\n  capabilities = ["list"]\n  list_scan_response_keys_filter_path = "{{ .path }}{{ .key }}"\n}`;
    expect(hcl).toContain(block("prod"));
    expect(hcl).toContain(block("dev"));
    expect(hcl.match(/list_scan_response_keys_filter_path/g)?.length).toBe(2);
  });

  it("adds no root list unless asked", () => {
    const hcl = buildAccessPolicy({ envs: [{ mount: "prod" }], level: "viewer", paths: ["payments/*"] });
    expect(hcl).not.toContain('path "prod/metadata" {');
    expect(hcl).not.toContain("list_scan_response_keys_filter_path");
  });

  it("adds no root list for env folders, keeping nested folder grants intact", () => {
    const hcl = buildAccessPolicy({
      envs: [{ mount: "secret", envPath: "prod/app" }, { mount: "secret", envPath: "prod" }],
      level: "admin",
      paths: ["app"],
      listRoots: true,
    });
    expect(hcl).not.toContain("list_scan_response_keys_filter_path");
    expect(hcl).toContain(
      'path "secret/metadata/prod/app" {\n  capabilities = ["create", "read", "update", "delete", "list"]\n}',
    );
  });
});

describe("supportsListFilter", () => {
  it.each([
    ["2.4.0", true],
    ["v2.4.1", true],
    ["2.7.3", true],
    ["2.10.0", true],
    ["3.0.0", true],
    ["2.4.0-beta1", true],
    ["(version unknown)", true],
    ["", true],
    ["2.3.", true],
    ["2.3.unknown", true],
    ["2.3.2", false],
    ["v2.3.0-beta1", false],
    ["1.9.0", false],
  ])("%s -> %s", (version, ok) => {
    expect(supportsListFilter(version)).toBe(ok);
  });
});
