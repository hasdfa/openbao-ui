import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  config: vi.fn(), start: vi.fn(), callback: vi.fn(), session: vi.fn(),
  get: vi.fn(), set: vi.fn(), getAll: vi.fn(),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: mocks.get, set: mocks.set, getAll: mocks.getAll }) }));
vi.mock("@/lib/ui-store", () => ({ getConfig: mocks.config }));
vi.mock("@/lib/openbao", async (original) => ({
  ...await original<typeof import("@/lib/openbao")>(),
  openbao: { oidcAuthURL: mocks.start, oidcCallback: mocks.callback },
}));
vi.mock("@/lib/session", () => ({ setToken: mocks.session }));

import { GET as callback } from "@/app/api/auth/oidc/callback/route";
import { POST as start } from "@/app/api/auth/oidc/start/route";
import { oidcCookieName } from "@/lib/session-cookies";

const jar = new Map<string, string>();
const providerUrl = "https://provider.invalid/authorize?state=synthetic";
const login = (data: object, headers?: HeadersInit) => start(new NextRequest("https://ui.example/ui2/api/auth/oidc/start", {
  method: "POST", headers, body: JSON.stringify(data),
}));

beforeEach(() => {
  vi.resetAllMocks();
  jar.clear();
  mocks.get.mockImplementation((name: string) => jar.has(name) ? { value: jar.get(name) } : undefined);
  mocks.set.mockImplementation((name: string, value: string) => value ? jar.set(name, value) : jar.delete(name));
  mocks.getAll.mockImplementation(() => [...jar.keys()].map(name => ({ name })));
  mocks.config.mockReturnValue({ oidcDomainRoles: { mount: "staff/google", roles: [
    { domain: "example.com", role: "staff" }, { domain: "vendor.example", role: "partner" },
  ] } });
});

it("resolves the work-email role and sets a transaction for the selected mount", async () => {
  mocks.start.mockResolvedValue({ data: { auth_url: "https://accounts.google.com/authorize?state=google" } });
  const result = await login({ mount: "staff/google", email: "work@example.com" });
  expect(await result.json()).toEqual({ authUrl: "https://accounts.google.com/authorize?state=google&hd=example.com" });
  expect(mocks.start).toHaveBeenCalledWith("staff/google", "staff", "https://ui.example/ui2/api/auth/oidc/callback", expect.any(String), "");
  expect(mocks.set).toHaveBeenCalledWith(oidcCookieName("google"), `${mocks.start.mock.calls[0][3]}|staff/google|`, expect.objectContaining({ httpOnly: true, maxAge: 300 }));
});

it("rejects unknown domains and oversized OIDC requests before contacting OpenBao", async () => {
  expect((await login({ mount: "staff/google", email: "work@other.example" })).status).toBe(400);
  expect((await login({ role: "a".repeat(4096) })).status).toBe(413);
  expect(mocks.start).not.toHaveBeenCalled();
});

it("uses the Google role map only on its configured namespace and mount", async () => {
  const mount = "staff/google";
  mocks.start.mockResolvedValue({ data: { auth_url: providerUrl } });
  const root = await login({ mount });
  expect(root.status).toBe(400);
  expect(await root.json()).toMatchObject({ needsEmail: true });
  for (const role of [undefined, "child-staff"]) {
    expect((await login({ mount, namespace: "child", role })).status).toBe(200);
    expect(mocks.start).toHaveBeenLastCalledWith(mount, role, expect.any(String), expect.any(String), "child");
  }
  mocks.config.mockReturnValue({ oidcDomainRoles: { namespace: "child", mount, roles: [
    { domain: "child.example", role: "child-staff" },
  ] } });
  expect((await login({ mount })).status).toBe(200);
  expect(mocks.start).toHaveBeenLastCalledWith(mount, undefined, expect.any(String), expect.any(String), "");
  expect((await login({ mount, namespace: "/child/" })).status).toBe(200);
  expect(mocks.start).toHaveBeenLastCalledWith(mount, "child-staff", expect.any(String), expect.any(String), "child");
});

it("completes overlapping sign-ins in reverse order with each tab's mount, namespace and nonce", async () => {
  mocks.start.mockResolvedValueOnce({ data: { auth_url: "https://provider.invalid/auth?state=one" } })
    .mockResolvedValueOnce({ data: { auth_url: "https://provider.invalid/auth?state=two" } });
  expect((await login({ mount: "root-sso" })).status).toBe(200);
  expect((await login({ mount: "team-sso", namespace: "/org/team/" })).status).toBe(200);
  const [first, second] = mocks.start.mock.calls;
  mocks.callback.mockResolvedValue({ auth: { client_token: "fixture-token", lease_duration: 60 } });
  const finish = (state: string) => callback(new NextRequest(`https://ui.example/ui2/api/auth/oidc/callback?code=c&state=${state}`));
  expect((await finish("two")).cookies.get("bao_ns")?.value).toBe("org/team");
  expect(mocks.callback).toHaveBeenCalledWith("team-sso", "two", "c", second[3], "org/team");
  expect((await finish("two")).headers.get("location")).toContain("Invalid+OIDC+callback");
  const root = await finish("one");
  expect(root.headers.get("location")).toBe("/ui2");
  expect(root.cookies.get("bao_ns")?.value).toBe("");
  expect(mocks.callback).toHaveBeenCalledWith("root-sso", "one", "c", first[3], "");
  expect(mocks.session).toHaveBeenCalledWith("fixture-token", 60);
  expect(jar.size).toBe(0);
});

it("bounds abandoned transactions in a browser and rejects an invalid namespace before contacting OpenBao", async () => {
  expect((await login({ namespace: "org//team" })).status).toBe(400);
  for (let n = 0; n < 8; n++) jar.set(oidcCookieName(String(n)), "pending");
  expect((await login({ mount: "generic" })).status).toBe(429);
  expect(mocks.start).not.toHaveBeenCalled();
});

it("keeps a per-email limit and lets unrelated generic starts proceed", async () => {
  mocks.start.mockResolvedValue({ data: { auth_url: providerUrl } });
  for (let i = 0; i < 21; i++) {
    jar.clear();
    expect((await login({ mount: "generic" })).status).toBe(200);
    expect((await login({ mount: "staff/google", email: "limits@example.com" })).status).toBe(i < 20 ? 200 : 429);
  }
  expect((await login({ mount: "staff/google", email: "other@example.com" })).status).toBe(200);
});

it("uses the external callback behind a host-rewriting compatibility proxy", async () => {
  mocks.start.mockResolvedValue({ data: { auth_url: providerUrl } });
  const result = await login({ mount: "generic" }, {
    host: "internal:3000", "x-forwarded-host": "ui.example:8443",
    "x-forwarded-proto": "https", origin: "https://ui.example:8443",
  });
  expect(result.status).toBe(200);
  expect(mocks.start).toHaveBeenCalledWith("generic", undefined,
    "https://ui.example:8443/ui2/api/auth/oidc/callback", expect.any(String), "");
});
