import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  config: vi.fn(), start: vi.fn(), callback: vi.fn(), session: vi.fn(),
  get: vi.fn(), set: vi.fn(),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: mocks.get, set: mocks.set }) }));
vi.mock("@/lib/db", () => ({ getConfig: mocks.config }));
vi.mock("@/lib/openbao", async (original) => ({
  ...await original<typeof import("@/lib/openbao")>(),
  openbao: { oidcAuthURL: mocks.start, oidcCallback: mocks.callback },
}));
vi.mock("@/lib/session", () => ({ setToken: mocks.session }));

import { GET as callback } from "@/app/api/auth/oidc/callback/route";
import { POST as start } from "@/app/api/auth/oidc/start/route";
import { OIDC_MOUNT, OIDC_NONCE } from "@/lib/session-cookies";

const login = (data: object, headers?: HeadersInit) => start(new NextRequest("https://ui.example/ui2/api/auth/oidc/start", {
  method: "POST", headers, body: JSON.stringify(data),
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.config.mockReturnValue({ oidcDomainRoles: { mount: "staff/google", roles: [
    { domain: "example.com", role: "staff" }, { domain: "vendor.example", role: "partner" },
  ] } });
});

it("resolves the work-email role and sets a transaction for the selected mount", async () => {
  mocks.start.mockResolvedValue({ data: { auth_url: "https://accounts.google.com/authorize" } });
  const result = await login({ mount: "staff/google", email: "work@example.com" });
  expect(await result.json()).toEqual({ authUrl: "https://accounts.google.com/authorize?hd=example.com" });
  expect(mocks.start).toHaveBeenCalledWith("staff/google", "staff", "https://ui.example/ui2/api/auth/oidc/callback", expect.any(String));
  expect(mocks.set).toHaveBeenCalledWith(OIDC_NONCE, mocks.start.mock.calls[0][3], expect.objectContaining({ httpOnly: true, maxAge: 300 }));
  expect(mocks.set).toHaveBeenCalledWith(OIDC_MOUNT, "staff/google", expect.any(Object));
});

it("rejects unknown domains and oversized OIDC requests before contacting OpenBao", async () => {
  expect((await login({ mount: "staff/google", email: "work@other.example" })).status).toBe(400);
  expect((await login({ role: "a".repeat(4096) })).status).toBe(413);
  expect(mocks.start).not.toHaveBeenCalled();
});

it("uses the transaction once and stores the callback credential in the session", async () => {
  mocks.get.mockImplementation((name: string) => ({ value: name === OIDC_MOUNT ? "staff/google" : "fixture-nonce" }));
  mocks.callback.mockResolvedValue({ auth: { client_token: "fixture-token", lease_duration: 60 } });
  const res = await callback(new NextRequest("https://ui.example/ui2/api/auth/oidc/callback?code=c&state=s"));
  expect(res.headers.get("location")).toBe("/ui2");
  expect(mocks.callback).toHaveBeenCalledWith("staff/google", "s", "c", "fixture-nonce");
  expect(mocks.session).toHaveBeenCalledWith("fixture-token", 60);
  for (const name of [OIDC_MOUNT, OIDC_NONCE]) {
    expect(mocks.set).toHaveBeenCalledWith(name, "", expect.objectContaining({ maxAge: 0 }));
  }
});

it("keeps a per-email limit and lets unrelated generic starts proceed", async () => {
  mocks.start.mockResolvedValue({ data: { auth_url: "https://provider.invalid" } });
  for (let i = 0; i < 21; i++) {
    expect((await login({ mount: "generic" })).status).toBe(200);
    expect((await login({ mount: "staff/google", email: "limits@example.com" })).status).toBe(i < 20 ? 200 : 429);
  }
  expect((await login({ mount: "staff/google", email: "other@example.com" })).status).toBe(200);
});

it("uses the external callback behind a host-rewriting compatibility proxy", async () => {
  mocks.start.mockResolvedValue({ data: { auth_url: "https://provider.invalid" } });
  const result = await login({ mount: "generic" }, {
    host: "internal:3000", "x-forwarded-host": "ui.example:8443",
    "x-forwarded-proto": "https", origin: "https://ui.example:8443",
  });
  expect(result.status).toBe(200);
  expect(mocks.start).toHaveBeenCalledWith("generic", undefined,
    "https://ui.example:8443/ui2/api/auth/oidc/callback", expect.any(String));
});
