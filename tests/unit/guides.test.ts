import { describe, expect, it } from "vitest";

import { buildSnippets } from "@/lib/guides";

describe("buildSnippets", () => {
  const base = {
    addr: "https://bao.example.com",
    mount: "secret",
    path: "app/config",
    auth: "token" as const,
  };

  it("emits one snippet per supported language", () => {
    const ids = buildSnippets(base).map((s) => s.id);
    expect(ids).toEqual(["cli", "curl", "go", "python", "node", "agent"]);
  });

  it("substitutes the real address, mount and KV v2 data path", () => {
    const byId = Object.fromEntries(buildSnippets(base).map((s) => [s.id, s.code]));
    expect(byId.cli).toContain('BAO_ADDR="https://bao.example.com"');
    expect(byId.cli).toContain("unset BAO_NAMESPACE VAULT_NAMESPACE");
    expect(byId.cli).toContain("bao kv get -mount=secret app/config");
    // curl / node hit the KV v2 read path under /v1
    expect(byId.curl).toContain("/v1/secret/data/app/config");
    expect(byId.node).toContain("/v1/secret/data/app/config");
    expect(byId.python).toContain('mount_point="secret"');
  });

  it("switches auth flow for AppRole", () => {
    const token = Object.fromEntries(
      buildSnippets(base).map((s) => [s.id, s.code]),
    );
    const approle = Object.fromEntries(
      buildSnippets({ ...base, auth: "approle" }).map((s) => [s.id, s.code]),
    );
    expect(token.cli).not.toContain("auth/approle/login");
    expect(approle.cli).toContain("auth/approle/login");
    expect(approle.curl).toContain("role_id");
  });

  it("normalizes slashes and falls back to sane defaults", () => {
    const out = Object.fromEntries(
      buildSnippets({ addr: "https://x/", mount: "/kv/", path: "/a/b/", auth: "token" }).map(
        (s) => [s.id, s.code],
      ),
    );
    expect(out.curl).toContain("/v1/kv/data/a/b");
    expect(out.curl).not.toContain("//v1");
  });
});

it("sets the namespace before both AppRole login and secret reads", () => {
  const snippets = buildSnippets({ addr: "https://api.example", mount: "secret", path: "app/config", auth: "approle", namespace: "org/team" });
  const code = Object.fromEntries(snippets.map(s => [s.id, s.code]));
  expect(code.cli).toMatch(/export BAO_NAMESPACE="org\/team"[\s\S]*auth\/approle\/login[\s\S]*bao kv get/);
  expect(code.curl.match(/-H "X-Vault-Namespace: \$BAO_NAMESPACE"/g)).toHaveLength(2);
  expect(code.node.match(/"X-Vault-Namespace": "org\/team"/g)).toHaveLength(2);
  expect(code.go).toContain('client.SetNamespace("org/team")');
  expect(code.python).toContain('namespace="org/team"');
  expect(code.agent).toContain('namespace = "org/team"');
});

it("quotes shell substitutions and encodes URL path components", () => {
  const snippets = buildSnippets({ addr: "https://api.example", mount: "secret", path: "app/a b?field", auth: "token", namespace: "org/$team" });
  const code = Object.fromEntries(snippets.map(s => [s.id, s.code]));
  expect(code.cli).toContain('export BAO_NAMESPACE="org/\\$team"');
  expect(code.cli).toContain("bao kv get -mount=secret 'app/a b?field'");
  expect(code.curl).toContain("/v1/secret/data/app/a%20b%3Ffield");
});
