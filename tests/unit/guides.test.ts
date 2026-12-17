import { describe, expect, it } from "vitest";

import { buildAppRoleSetup, buildSnippets } from "@/lib/guides";

describe("buildSnippets", () => {
  const base = {
    addr: "https://bao.example.com",
    mount: "secret",
    path: "app/config",
    auth: "token" as const,
    v2: true,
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
    expect(byId.curl).toContain("| jq '.data.data'");
    expect(byId.node).toContain("/v1/secret/data/app/config");
    expect(byId.node).toContain("console.log(data.data);");
    expect(byId.go).toContain('client.KVv2("secret").Get(');
    expect(byId.go).not.toContain("KVv1");
    expect(byId.python).toContain('mount_point="secret"');
    expect(byId.python).toContain("kv.v2.read_secret_version(");
    expect(byId.python).toContain('print(resp["data"]["data"])');
    expect(byId.python).not.toContain("kv.v1");
    expect(byId.agent).toContain('with secret "secret/data/app/config"');
    expect(byId.agent).toContain("range $k, $v := .Data.data }}");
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
      buildSnippets({ addr: "https://x/", mount: "/kv/", path: "/a/b/", auth: "token", v2: true }).map(
        (s) => [s.id, s.code],
      ),
    );
    expect(out.curl).toContain("/v1/kv/data/a/b");
    expect(out.curl).not.toContain("//v1");
  });
});

describe("KV v1 / generic mounts", () => {
  const v1 = {
    addr: "https://bao.example.com",
    mount: "legacy",
    path: "app/config",
    auth: "token" as const,
    v2: false,
  };

  it("reads the flat path and top-level data in every snippet", () => {
    const byId = Object.fromEntries(buildSnippets(v1).map((s) => [s.id, s.code]));
    expect(byId.curl).toContain(`"$BAO_ADDR/v1/legacy/app/config" | jq '.data'`);
    expect(byId.curl).not.toContain("legacy/data/");
    expect(byId.curl).not.toContain(".data.data");
    expect(byId.node).toContain("/v1/legacy/app/config");
    expect(byId.node).toContain("console.log(data);");
    expect(byId.node).not.toContain("data.data");
    expect(byId.node).not.toContain("legacy/data/");
    expect(byId.go).toContain('client.KVv1("legacy").Get(ctx, "app/config")');
    expect(byId.go).not.toContain("KVv2");
    expect(byId.python).toContain("client.secrets.kv.v1.read_secret(");
    expect(byId.python).toContain('print(resp["data"])');
    expect(byId.python).not.toContain("kv.v2");
    expect(byId.python).not.toContain('["data"]["data"]');
    expect(byId.agent).toContain('with secret "legacy/app/config"');
    expect(byId.agent).toContain("range $k, $v := .Data }}");
    expect(byId.agent).not.toContain(".Data.data");
    expect(byId.agent).not.toContain("legacy/data/");
  });

  it("keeps the CLI snippet identical to v2", () => {
    const cli = buildSnippets(v1).find((s) => s.id === "cli");
    const v2Cli = buildSnippets({ ...v1, v2: true }).find((s) => s.id === "cli");
    expect(cli?.code).toContain("bao kv get -mount=legacy app/config");
    expect(cli).toEqual(v2Cli);
  });

  it("encodes v1 URL path components", () => {
    const curl = buildSnippets({ ...v1, path: "app/a b?field" }).find((s) => s.id === "curl");
    expect(curl?.code).toContain("/v1/legacy/app/a%20b%3Ffield");
  });

  it("AppRole login flow is unchanged for v1", () => {
    const curl = buildSnippets({ ...v1, auth: "approle" }).find((s) => s.id === "curl");
    expect(curl?.code).toContain("auth/approle/login");
    expect(curl?.code).toContain("/v1/legacy/app/config");
  });
});

describe("buildAppRoleSetup", () => {
  it("grants read on the KV v2 data and metadata paths", () => {
    const setup = buildAppRoleSetup({ mount: "secret", path: "app/config", v2: true });
    expect(setup).toContain('path "secret/data/app/config" {\n  capabilities = ["read"]\n}');
    expect(setup).toContain('path "secret/metadata/app/config" {\n  capabilities = ["read"]\n}');
  });

  it("grants read on a single flat path for KV v1", () => {
    const setup = buildAppRoleSetup({ mount: "legacy", path: "app/config", v2: false });
    expect(setup).toContain('path "legacy/app/config" {\n  capabilities = ["read"]\n}');
    expect(setup).not.toContain("legacy/data/");
    expect(setup).not.toContain("metadata");
  });

  it("normalizes slashes for KV v1", () => {
    const setup = buildAppRoleSetup({ mount: "/legacy/", path: "/app/config/", v2: false });
    expect(setup).toContain('path "legacy/app/config"');
  });

  const names = (mount: string, path: string, v2 = true) => {
    const setup = buildAppRoleSetup({ mount, path, v2 });
    return {
      setup,
      role: setup.match(/auth\/approle\/role\/(\S+) \\/)?.[1] ?? "",
      policy: setup.match(/bao policy write (\S+) -/)?.[1] ?? "",
    };
  };
  const odd: [string, string][] = [
    ["prod", "example-"], ["prod", "-x"], ["prod", "'; rm -rf /"], ["prod", "$(id)"],
    ["日本", "秘密"], ["prod", "x".repeat(5000)],
  ];

  it("names the role and policy after the mount and path", () => {
    const { setup, role, policy } = names("staging", "app/config");
    expect(role).toBe("staging.app.config.c4fd724c21ee");
    expect(policy).toBe(`${role}-read`);
    expect(setup).toContain(`token_policies="${policy}"`);
    expect(setup).toContain(`auth/approle/role/${role}/role-id`);
    expect(setup).toContain(`auth/approle/role/${role}/secret-id`);
  });

  it.each([true, false])("gives each environment its own identity (v2: %s)", (v2) => {
    const staging = names("staging", "app/config", v2);
    const prod = names("prod", "app/config", v2);
    expect(staging.role).not.toBe(prod.role);
    expect(staging.policy).not.toBe(prod.policy);
    for (const [mount, { setup }] of [["staging", staging], ["prod", prod]] as const) {
      const paths = setup.match(/^path "[^"]*"/gm);
      expect(paths).toEqual(
        v2 ? [`path "${mount}/data/app/config"`, `path "${mount}/metadata/app/config"`] : [`path "${mount}/app/config"`],
      );
    }
  });

  it.each([
    [["prod", "app/config"], ["prod", "app/db"]],
    [["prod", "a/b-c"], ["prod", "a-b/c"]],
    [["prod", "App"], ["prod", "app-736c6860"]],
    [["team", "kv/app"], ["team/kv", "app"]],
    [["Prod", "app/config"], ["prod", "app/config"]],
  ])("keeps %j and %j apart", ([m1, p1], [m2, p2]) => {
    expect(names(m1, p1).role).not.toBe(names(m2, p2).role);
  });

  it("pins the hash (UTF-8 bytes, zero-padded hex)", () => {
    expect(names("prod", "app/db").role).toBe("prod.app.db.0ef54cf18cf7");
    expect(names("日本", "秘密").role).toBe("app.737259b8a2a3");
  });

  it.each(odd)("produces a valid, bounded, non-legacy name for %s / %s", (mount, path) => {
    const { role, policy } = names(mount, path);
    expect(role).toMatch(/^\w(?:[\w.-]*\w)?$/);
    expect(role.length).toBeLessThanOrEqual(61);
    expect(policy).toBe(`${role}-read`);
    expect(policy.length).toBeLessThanOrEqual(66);
    expect(role).toContain(".");
    expect(role).not.toMatch(/^[a-z0-9_-]+$/);
  });

  it("keeps a newline in the path inside the script comment", () => {
    const { setup } = names("prod", "a\nrm -rf x");
    expect(setup).toContain('# Names come from "prod/a\\nrm -rf x"; re-running updates this identity.\n');
    expect(setup).not.toMatch(/^rm -rf/m);
  });

  it("defaults an empty path to app/config", () => {
    const { setup, role } = names("prod", "");
    expect(role.startsWith("prod.app.config.")).toBe(true);
    expect(setup).toContain('path "prod/data/app/config"');
  });

  it("names do not depend on the KV version", () => {
    const { role, policy } = names("prod", "app/config");
    expect(names("prod", "app/config", false)).toMatchObject({ role, policy });
  });
});

it("sets the namespace before both AppRole login and secret reads", () => {
  const snippets = buildSnippets({ addr: "https://api.example", mount: "secret", path: "app/config", auth: "approle", namespace: "org/team", v2: true });
  const code = Object.fromEntries(snippets.map(s => [s.id, s.code]));
  expect(code.cli).toMatch(/export BAO_NAMESPACE="org\/team"[\s\S]*auth\/approle\/login[\s\S]*bao kv get/);
  expect(code.curl.match(/-H "X-Vault-Namespace: \$BAO_NAMESPACE"/g)).toHaveLength(2);
  expect(code.node.match(/"X-Vault-Namespace": "org\/team"/g)).toHaveLength(2);
  expect(code.go).toContain('client.SetNamespace("org/team")');
  expect(code.python).toContain('namespace="org/team"');
  expect(code.agent).toContain('namespace = "org/team"');
});

it("quotes shell substitutions and encodes URL path components", () => {
  const snippets = buildSnippets({ addr: "https://api.example", mount: "secret", path: "app/a b?field", auth: "token", namespace: "org/$team", v2: true });
  const code = Object.fromEntries(snippets.map(s => [s.id, s.code]));
  expect(code.cli).toContain('export BAO_NAMESPACE="org/\\$team"');
  expect(code.cli).toContain("bao kv get -mount=secret 'app/a b?field'");
  expect(code.curl).toContain("/v1/secret/data/app/a%20b%3Ffield");
});
