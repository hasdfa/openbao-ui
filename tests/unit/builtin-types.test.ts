import { describe, expect, it } from "vitest";

import { SUPPORTED, destinationFor, engineMeta, engineType } from "@/components/secrets/engines";
import { authType } from "@/lib/auth-methods";

describe("engineType", () => {
  it("maps child-namespace built-ins to their root names", () => {
    expect(engineType("ns_cubbyhole")).toBe("cubbyhole");
    expect(engineType("ns_identity")).toBe("identity");
    expect(engineType("ns_system")).toBe("system");
  });

  it("passes other types through", () => {
    for (const t of ["cubbyhole", "kv", "transit", "ns_token", "ns_foo"]) {
      expect(engineType(t)).toBe(t);
    }
  });

  it("makes child-namespace built-ins supported, with root destinations", () => {
    for (const t of ["ns_cubbyhole", "ns_identity", "ns_system"]) {
      expect(SUPPORTED.has(engineType(t))).toBe(true);
    }
    expect(destinationFor(engineType("ns_identity"), "identity")).toBe("/access/identity");
    expect(destinationFor(engineType("ns_system"), "sys")).toBe("/operations");
    expect(destinationFor(engineType("ns_cubbyhole"), "cubbyhole")).toBe("/secrets/cubbyhole");
    expect(engineMeta(engineType("ns_cubbyhole")).blurb).toBe("Per-token private storage");
  });
});

describe("authType", () => {
  it("maps ns_token to token", () => {
    expect(authType("ns_token")).toBe("token");
  });

  it("passes other types through", () => {
    for (const t of ["token", "userpass", "oidc", "ns_cubbyhole", "ns_foo"]) {
      expect(authType(t)).toBe(t);
    }
  });
});
