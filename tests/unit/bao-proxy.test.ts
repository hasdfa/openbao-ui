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
const forward = (body: string) => POST(new NextRequest("https://ui.example/ui2/api/bao/secret/data/demo", {
  method: "POST", headers: { "x-vault-namespace": "team" }, body,
}), { params: Promise.resolve({ path: ["secret", "data", "demo"] }) });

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
    redirect: "error", signal: expect.any(AbortSignal),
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
