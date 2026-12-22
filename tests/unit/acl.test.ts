import { describe, expect, it } from "vitest";

import { canPath } from "@/lib/acl";

const acl = (exact: Record<string, string[]> = {}, glob: Record<string, string[]> = {}) => ({
  root: false,
  exact,
  glob,
});

const opsPolicies = acl({ "ops/sys/policies/acl": ["list"] });
const teamMounts = acl({}, { "ops/team/sys/mounts/team/": ["create", "read", "update", "delete", "list"] });

describe("canPath", () => {
  it("matches root-namespace grants unprefixed", () => {
    expect(canPath(acl({ "sys/policies/acl": ["list"] }), "", "sys/policies/acl", ["read", "list"])).toBe(true);
  });

  it("matches a child-namespace grant by its absolute key", () => {
    expect(canPath(opsPolicies, "ops", "sys/policies/acl", ["read", "list"])).toBe(true);
    expect(canPath(opsPolicies, "ops", "sys/audit", ["read", "list"])).toBe(false);
  });

  it("does not apply a root-namespace exact grant in a child namespace", () => {
    expect(canPath(acl({ "sys/policies/acl": ["list"] }), "ops", "sys/policies/acl", ["read", "list"])).toBe(false);
  });

  it("matches globs in nested namespaces", () => {
    expect(canPath(teamMounts, "ops/team", "sys/mounts/team/kv", ["create"])).toBe(true);
    expect(canPath(teamMounts, "ops", "sys/mounts/team/kv", ["create"])).toBe(false);
  });

  it("applies a parent-namespace grant for a child path", () => {
    expect(canPath(acl({ "ops/team/sys/policies/acl": ["list"] }), "ops/team", "sys/policies/acl", ["list"])).toBe(true);
  });

  it("applies namespace-wide globs to the namespace and its children only", () => {
    const opsWide = acl({}, { "ops/": ["read"] });
    expect(canPath(opsWide, "ops", "sys/audit", ["read"])).toBe(true);
    expect(canPath(opsWide, "ops/team", "sys/audit", ["read"])).toBe(true);
    expect(canPath(opsWide, "", "sys/audit", ["read"])).toBe(false);
    expect(canPath(acl({}, { "": ["read"] }), "ops", "sys/audit", ["read"])).toBe(true);
  });

  it("lets the longest glob prefix win across namespace levels", () => {
    expect(canPath(acl({}, { "ops/": ["read"], "ops/sys/": ["deny"] }), "ops", "sys/audit", ["read"])).toBe(false);
  });

  it("cleans the namespace as OpenBao does", () => {
    for (const ns of ["/ops/", " ops"]) {
      expect(canPath(opsPolicies, ns, "sys/policies/acl", ["list"])).toBe(true);
    }
    for (const ns of ["ops//team", "ops/./team"]) {
      expect(canPath(teamMounts, ns, "sys/mounts/team/kv", ["create"])).toBe(true);
    }
    expect(canPath(opsPolicies, "ops/team/..", "sys/policies/acl", ["list"])).toBe(true);
    expect(canPath(teamMounts, "ops/team/..", "sys/mounts/team/kv", ["create"])).toBe(false);
  });

  it("allows everything while loading and for root tokens", () => {
    expect(canPath(undefined, "ops", "sys/audit", ["read"])).toBe(true);
    expect(canPath({ root: true, exact: {}, glob: {} }, "ops", "sys/audit", ["sudo"])).toBe(true);
  });
});
