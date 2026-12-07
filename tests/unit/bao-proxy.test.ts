import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ lookup: vi.fn(), token: vi.fn() }));
vi.mock("@/lib/session", () => ({ getToken: mocks.token }));
vi.mock("@/lib/openbao", async (original) => ({
  ...await original<typeof import("@/lib/openbao")>(), openbao: { lookupSelf: mocks.lookup },
}));
import { POST } from "@/app/api/bao/[...path]/route";
import { OpenBaoRequestError } from "@/lib/openbao";

const upstream = vi.fn();
const forward = (body: string, path = ["secret", "data", "demo"]) => POST(new NextRequest("https://ui.example/ui2/api/bao/secret/data/demo", {
  method: "POST", headers: { "x-vault-namespace": "team" }, body,
}), { params: Promise.resolve({ path }) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", upstream);
  mocks.token.mockResolvedValue("fixture");
});
afterEach(() => vi.unstubAllGlobals());

it("validates the token independently of the selected workspace and bounds upstream calls", async () => {
  upstream.mockResolvedValue(new Response(null, { status: 204 }));
  expect((await forward("{}")).status).toBe(204);
  expect(mocks.lookup).toHaveBeenCalledWith("fixture");
  expect(upstream).toHaveBeenCalledWith(expect.stringContaining("/v1/secret/data/demo"), expect.objectContaining({
    headers: expect.objectContaining({ "X-Vault-Namespace": "team", "X-Vault-Token": "fixture" }),
    redirect: "manual", signal: expect.any(AbortSignal),
  }));
});

it("returns JSON failures at either stream limit", async () => {
  expect((await forward("x".repeat(2 * 1024 * 1024 + 1))).status).toBe(413);
  expect(upstream).not.toHaveBeenCalled();
  upstream.mockResolvedValue(new Response(new Uint8Array(4 * 1024 * 1024 + 1)));
  const response = await forward("{}");
  expect(response.status).toBe(502);
  expect(await response.json()).toHaveProperty("errors");
});

it("rejects expired sessions before forwarding", async () => {
  mocks.lookup.mockRejectedValue(new OpenBaoRequestError(403, ["expired"]));
  expect((await forward("{}")).status).toBe(401);
  expect(upstream).not.toHaveBeenCalled();
});

it.each(["lookup-self", "lookup", "lookup-accessor", "renew-self", "renew", "renew-accessor"])(
  "returns only UI metadata for token %s", async operation => {
    const lookup = operation.startsWith("lookup");
    const envelope = lookup
      ? { data: { id: "fixture", accessor: "a", display_name: "staff", meta: { private: "omit" } } }
      : { auth: { client_token: "fixture", lease_duration: 60, private: "omit" } };
    upstream.mockResolvedValue(Response.json(envelope));
    const result = await forward("{}", ["auth", "token", operation]);
    expect(await result.json()).toEqual(lookup
      ? { data: { accessor: "a", display_name: "staff" } } : { auth: { lease_duration: 60 } });
  },
);

it("preserves newly issued credentials", async () => {
  const credential = { auth: { client_token: "new-child", accessor: "a" } };
  upstream.mockResolvedValue(Response.json(credential));
  expect(await (await forward("{}", ["auth", "token", "create"])).json()).toEqual(credential);
});

it("rejects a standby redirect without making another upstream request", async () => {
  upstream.mockResolvedValue(Response.redirect("https://other.invalid", 307));
  expect((await forward("{}")).status).toBe(502);
  expect(upstream).toHaveBeenCalledTimes(1);
});

it("filters the session token on a namespace-qualified lookup and preserves a matching KV path", async () => {
  upstream.mockResolvedValueOnce(Response.json({ data: { id: "fixture", accessor: "a" } }));
  const lookup = await forward("{}", ["team", "auth", "token", "lookup-self"]);
  expect(await lookup.json()).toEqual({ data: { accessor: "a" } });
  const secret = { data: { data: { id: "application-id" }, metadata: { version: 1 } } };
  upstream.mockResolvedValueOnce(Response.json(secret));
  const read = await forward("{}", ["secret", "data", "auth", "token", "lookup-self"]);
  expect(await read.json()).toEqual(secret);
});
