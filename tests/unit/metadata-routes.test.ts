import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ token: vi.fn(), lookup: vi.fn(), capabilities: vi.fn(), operator: vi.fn(), read: vi.fn(), write: vi.fn() }));
vi.mock("@/lib/session", () => ({ getToken: mocks.token }));
vi.mock("@/lib/openbao", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/openbao")>(),
  openbao: { lookupSelf: mocks.lookup, capabilitiesSelf: mocks.capabilities },
}));
vi.mock("@/lib/ui-admin", () => ({ requireOperator: mocks.operator }));
vi.mock("@/lib/db", () => ({
  getConfig: mocks.read, listLabels: mocks.read, setConfig: mocks.write, upsertLabel: mocks.write,
  updateConfig: async (key: string, update: (current: unknown) => unknown) => {
    const next = update(await mocks.read(key));
    mocks.write(key, next);
    return next;
  },
}));

import { OpenBaoRequestError } from "@/lib/openbao";
import * as labels from "@/app/api/labels/route";
import * as roles from "@/app/api/access-roles/route";
import * as credentials from "@/app/api/project-credentials/route";
import * as templates from "@/app/api/role-templates/route";
import * as onboarding from "@/app/api/onboarding/route";
import * as config from "@/app/api/ui-config/route";

const routes = [labels, roles, credentials, templates, onboarding];
const request = (namespace = "team", method = "GET") => new NextRequest("http://localhost/ui2/api/test", {
  method, headers: { "x-vault-namespace": namespace, "sec-fetch-site": "same-origin", "content-type": "application/json" },
  ...(method === "PUT" ? { body: JSON.stringify({ dismissed: true }) } : {}),
});
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("OPENBAO_UI_INVASIVE_MODE", "managed");
  mocks.token.mockResolvedValue("token");
  mocks.read.mockResolvedValue(null);
  mocks.lookup.mockResolvedValue({ data: { namespace_path: "team/" } });
  mocks.capabilities.mockRejectedValue(new OpenBaoRequestError(403, ["denied"]));
  mocks.operator.mockImplementation(() => new Response(null, { status: 403 }));
});

describe("metadata route boundaries", () => {
  it("rejects revoked cookies on every GET before reading SQLite", async () => {
    mocks.lookup.mockRejectedValue(new OpenBaoRequestError(403, ["revoked"]));
    for (const route of routes) expect((await route.GET(request())).status).toBe(401);
    expect(mocks.read).not.toHaveBeenCalled();
  });
  it("rejects foreign namespaces on every GET before reading SQLite", async () => {
    for (const route of routes) expect((await route.GET(request("other"))).status).toBe(403);
    expect(mocks.read).not.toHaveBeenCalled();
  });
  it("allows same-namespace reads for valid non-operators", async () => {
    for (const route of routes) expect((await route.GET(request())).status).toBe(200);
    expect(mocks.read).toHaveBeenCalledTimes(routes.length);
  });
  it("allows a token that can enter a foreign namespace to read metadata", async () => {
    mocks.capabilities.mockResolvedValue({ data: { "sys/mounts": ["read"] } });
    expect((await labels.GET(request("other"))).status).toBe(200);
    expect(mocks.read).toHaveBeenCalled();
  });
  it("fails closed on namespace probe errors before SQLite", async () => {
    mocks.capabilities.mockRejectedValue(new Error("offline"));
    expect((await labels.GET(request("other"))).status).toBe(502);
    expect(mocks.read).not.toHaveBeenCalled();
  });
  it("rejects revoked and cross-namespace onboarding writes before SQLite", async () => {
    expect((await onboarding.PUT(request("other", "PUT"))).status).toBe(403);
    mocks.lookup.mockRejectedValue(new OpenBaoRequestError(403, ["revoked"]));
    expect((await onboarding.PUT(request("team", "PUT"))).status).toBe(401);
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it("canonicalizes the authorized namespace in storage keys", async () => {
    expect((await onboarding.PUT(request("/team/", "PUT"))).status).toBe(200);
    expect(mocks.write).toHaveBeenCalledWith("onboarding::team", expect.objectContaining({ dismissed: true }));
  });

  it("answers 404 for managed-only stores in raw mode, before authenticating", async () => {
    vi.stubEnv("OPENBAO_UI_INVASIVE_MODE", "raw");
    for (const route of [roles, credentials, templates, onboarding]) {
      expect((await route.GET(request())).status).toBe(404);
      expect((await route.PUT(request("team", "PUT"))).status).toBe(404);
    }
    expect((await labels.GET(request())).status).toBe(200);
    expect(mocks.token).toHaveBeenCalledTimes(1);
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("rejects malformed entries before changing a stored collection", async () => {
    mocks.operator.mockResolvedValue(undefined);
    for (const [route, value] of [
      [roles, { roles: [null] }],
      [templates, { templates: [{ name: "missing-policy" }] }],
      [credentials, { creds: [{ project: "api", mount: "approle", roles: [] }] }],
      [onboarding, { steps: { connect: "yes" } }],
      [labels, { scope: "project", ref: "api", label: 17 }],
    ] as const) {
      const req = new NextRequest(request("team", "PUT").url, {
        method: "PUT", headers: { "x-vault-namespace": "team" }, body: JSON.stringify(value),
      });
      expect((await route.PUT(req)).status).toBe(400);
    }
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("bounds a streamed metadata body without a declared length", async () => {
    const req = new NextRequest(request().url, {
      method: "PUT", headers: { "x-vault-namespace": "team" },
      body: JSON.stringify({ steps: { ["s".repeat(32 * 1024)]: true } }),
    });
    expect((await onboarding.PUT(req)).status).toBe(413);
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("reports a storage outage as a JSON error on every metadata read", async () => {
    mocks.read.mockImplementation(() => { throw new Error("storage offline"); });
    for (const route of [...routes, config]) {
      const response = await route.GET(request());
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ errors: [expect.any(String)] });
    }
  });

  it("answers 503 for unreadable stored lists instead of an empty one", async () => {
    for (const [route, value] of [
      [roles, [{ name: "r", level: "owner" }]],
      [templates, [{ name: "missing-policy" }]],
      [credentials, {}],
    ] as const) {
      mocks.read.mockResolvedValue(value);
      expect((await route.GET(request())).status).toBe(503);
    }
  });

  it("refuses to serve login settings whose sign-in rules are unreadable", async () => {
    mocks.read.mockResolvedValue({ oidcDomainRoles: { mount: "oidc", roles: "none" } });
    expect((await config.GET()).status).toBe(503);
  });

  it("keeps settings this version does not know, without exposing them", async () => {
    mocks.operator.mockResolvedValue(undefined);
    mocks.read.mockResolvedValue({ fromNewerVersion: { a: 1 }, hideTokenLogin: true });
    const req = new NextRequest(request().url, { method: "PUT", body: JSON.stringify({ hideTokenLogin: false }) });
    expect((await config.PUT(req)).status).toBe(200);
    expect(mocks.write).toHaveBeenLastCalledWith("ui", { fromNewerVersion: { a: 1 }, hideTokenLogin: false });
    expect(await (await config.GET()).json()).toEqual({ config: { hideTokenLogin: true } });
  });

  it("names the field that failed validation", async () => {
    mocks.operator.mockResolvedValue(undefined);
    const req = new NextRequest(request().url, {
      method: "PUT", body: JSON.stringify({ oidcDomainRoles: { mount: "../x", roles: [] } }),
    });
    expect(await (await config.PUT(req)).json()).toEqual({
      errors: ["invalid login settings: oidcDomainRoles.mount: is not a valid auth mount"],
    });
  });

  it("reads only supported branding fields from existing public config", async () => {
    mocks.read.mockReturnValue({
      branding: { title: "Team", privateNote: "private" }, hideTokenLogin: false,
      loginMethodOrder: ["oidc"], defaultLoginMethod: { privateNote: "private" },
    });
    expect(await (await config.GET()).json()).toEqual({
      config: { branding: { title: "Team" }, hideTokenLogin: false, loginMethodOrder: ["oidc"] },
    });
  });

  it("stores only the project credential definition, including nested role records", async () => {
    mocks.operator.mockResolvedValue(undefined);
    const role = { env: "dev", role: "service-dev", policy: "service-read" };
    const definition = {
      project: "service", level: "viewer", mount: "approle", paths: ["config"],
      env: { kind: "mounts", mounts: ["dev"] }, roles: [role], createdAt: 1,
    };
    const req = new NextRequest(request().url, {
      method: "PUT", headers: { "x-vault-namespace": "team" },
      body: JSON.stringify({ creds: [{ ...definition, secretId: "test", roles: [{ ...role, secretId: "test" }] }] }),
    });
    const response = await credentials.PUT(req);
    expect(await response.json()).toEqual({ creds: [definition] });
    expect(mocks.write).toHaveBeenCalledWith("project-credentials::team", [definition]);
    mocks.read.mockReturnValue([{ ...definition, secretId: "test", roles: [{ ...role, roleId: "test" }] }]);
    expect(await (await credentials.GET(request())).json()).toEqual({ creds: [definition] });
    mocks.read.mockReturnValue([definition, null]);
    expect((await credentials.GET(request())).status).toBe(503);
  });

  it("rejects read-only and unrecognized config keys before writing", async () => {
    mocks.operator.mockResolvedValue(undefined);
    for (const key of ["publicUrl", "oidcNeedsEmail", "other"]) {
      const req = new NextRequest(request().url, { method: "PUT", body: JSON.stringify({ [key]: true }) });
      expect((await config.PUT(req)).status).toBe(400);
    }
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("validates and stores the namespace selected by the Google setup wizard", async () => {
    mocks.operator.mockResolvedValue(undefined);
    const save = (namespace?: string) => config.PUT(new NextRequest(request().url, {
      method: "PUT", body: JSON.stringify({ oidcDomainRoles: { mount: "oidc", roles: [], namespace } }),
    }));
    expect((await save("org//team")).status).toBe(400);
    expect(mocks.write).not.toHaveBeenCalled();
    expect((await save("/org/team/")).status).toBe(200);
    expect(mocks.write).toHaveBeenLastCalledWith("ui", { oidcDomainRoles: { mount: "oidc", roles: [], namespace: "org/team" } });
    expect((await save()).status).toBe(200);
    expect(mocks.write).toHaveBeenLastCalledWith("ui", { oidcDomainRoles: { mount: "oidc", roles: [] } });
  });

  it("clears a login setting sent as null and keeps settings the patch omits", async () => {
    mocks.operator.mockResolvedValue(undefined);
    const oidcDomainRoles = { mount: "oidc", roles: [] };
    mocks.read.mockReturnValue({
      branding: { title: "Acme" }, defaultLoginMethod: "userpass", hideTokenLogin: true,
      loginMethodOrder: ["oidc"], oidcDomainRoles,
    });
    const req = new NextRequest(request().url, {
      method: "PUT", body: JSON.stringify({ branding: {}, defaultLoginMethod: null }),
    });
    const response = await config.PUT(req);
    expect(response.status).toBe(200);
    expect(mocks.write).toHaveBeenLastCalledWith("ui", {
      branding: {}, hideTokenLogin: true, loginMethodOrder: ["oidc"], oidcDomainRoles,
    });
    expect(mocks.write.mock.lastCall?.[1]).not.toHaveProperty("defaultLoginMethod");
    expect((await response.json()).config).not.toHaveProperty("defaultLoginMethod");
  });

  it("does not store null for a setting that was never set", async () => {
    mocks.operator.mockResolvedValue(undefined);
    mocks.read.mockReturnValue(null);
    const req = new NextRequest(request().url, {
      method: "PUT", body: JSON.stringify({ defaultLoginMethod: null, oidcDomainRoles: null }),
    });
    expect((await config.PUT(req)).status).toBe(200);
    expect(mocks.write).toHaveBeenCalledWith("ui", {});
  });

  it("keeps the default method when a patch omits it", async () => {
    mocks.operator.mockResolvedValue(undefined);
    mocks.read.mockReturnValue({ defaultLoginMethod: "userpass" });
    const oidcDomainRoles = { mount: "oidc", roles: [] };
    const req = new NextRequest(request().url, {
      method: "PUT", body: JSON.stringify({ oidcDomainRoles }),
    });
    expect((await config.PUT(req)).status).toBe(200);
    expect(mocks.write).toHaveBeenCalledWith("ui", { defaultLoginMethod: "userpass", oidcDomainRoles });
  });

  it("still rejects a wrongly typed default method", async () => {
    mocks.operator.mockResolvedValue(undefined);
    const req = new NextRequest(request().url, {
      method: "PUT", body: JSON.stringify({ defaultLoginMethod: 5 }),
    });
    expect((await config.PUT(req)).status).toBe(400);
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("accepts JSON encoded with a UTF-8 byte order mark", async () => {
    const req = new NextRequest(request().url, {
      method: "PUT", headers: { "x-vault-namespace": "team" }, body: '\uFEFF{"dismissed":true}',
    });
    expect((await onboarding.PUT(req)).status).toBe(200);
  });
});
