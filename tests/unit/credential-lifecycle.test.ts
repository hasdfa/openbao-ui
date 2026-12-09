import { beforeEach, describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({ mutationFn: null as null | ((vars: unknown) => Promise<unknown>) }));
vi.mock("@tanstack/react-query", () => ({
  useMutation: (options: { mutationFn: (vars: unknown) => Promise<unknown> }) => {
    hooks.mutationFn = options.mutationFn;
    return {};
  },
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: vi.fn(),
}));
vi.mock("@/lib/namespace", () => ({ useNamespace: () => ({ namespace: "team" }) }));

vi.mock("@/lib/bao-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/bao-client")>(),
  baoFetch: vi.fn(),
}));

import { baoFetch, BaoError } from "@/lib/bao-client";
import { deleteCredentialResources, assertCredentialNamesAvailable, useRotateSecretId, type ProjectCredential } from "@/lib/project-credentials";

const fetchBao = vi.mocked(baoFetch);
const cred: ProjectCredential = {
  project: "api", level: "viewer", env: { kind: "mounts", mounts: ["prod"] },
  mount: "approle", paths: ["api/*"], createdAt: 1,
  roles: [{ env: "prod", role: "legacy-api-prod", policy: "legacy-api-read" }],
};

beforeEach(() => vi.resetAllMocks());

describe("credential revocation", () => {
  it("propagates a denied role deletion", async () => {
    fetchBao.mockRejectedValueOnce(new BaoError(403, ["denied"]));
    await expect(deleteCredentialResources(cred, "team")).rejects.toThrow("denied");
    expect(fetchBao).toHaveBeenCalledTimes(1);
  });
  it("propagates a failed policy deletion after removing the role", async () => {
    fetchBao.mockResolvedValueOnce(null).mockRejectedValueOnce(new BaoError(503, ["sealed"]));
    await expect(deleteCredentialResources(cred, "team")).rejects.toThrow("sealed");
  });
  it("refuses to interpolate a stored path-traversal policy name", async () => {
    const bad = { ...cred, roles: [{ env: "prod", role: "ok-role", policy: "../../sys" }] };
    await expect(deleteCredentialResources(bad, "team")).rejects.toThrow(/Invalid stored/);
    expect(fetchBao).not.toHaveBeenCalled();
  });
  it("can retry partially completed deletion using saved legacy names", async () => {
    fetchBao.mockRejectedValueOnce(new BaoError(404, ["missing"])).mockResolvedValueOnce(null);
    await expect(deleteCredentialResources(cred, "team")).resolves.toBeUndefined();
    expect(fetchBao).toHaveBeenLastCalledWith({ path: "sys/policies/acl/legacy-api-read", method: "DELETE", namespace: "team" });
  });
});

describe("credential resource ownership", () => {
  const names = { role: "new-role", policy: "new-policy" };
  it("rejects an occupied role before any writes", async () => {
    fetchBao.mockResolvedValue({ data: {} });
    await expect(assertCredentialNamesAvailable(names, "approle", "team")).rejects.toThrow(/already exists/);
    expect(fetchBao.mock.calls.every(([request]) => request.method === undefined)).toBe(true);
  });
  it("rejects an occupied policy", async () => {
    fetchBao.mockRejectedValueOnce(new BaoError(404, ["missing"])).mockResolvedValueOnce({ data: {} });
    await expect(assertCredentialNamesAvailable(names, "approle", "team")).rejects.toThrow(/already exists/);
  });
  it("does not treat permission failures as missing resources", async () => {
    fetchBao.mockRejectedValue(new BaoError(403, ["denied"]));
    await expect(assertCredentialNamesAvailable(names, "approle", "team")).rejects.toThrow("denied");
  });
  it("allows names only when both resources are absent", async () => {
    fetchBao.mockRejectedValue(new BaoError(404, ["missing"]));
    await expect(assertCredentialNamesAvailable(names, "approle", "team")).resolves.toBeUndefined();
  });
});

describe("SecretID rotation", () => {
  const rotate = (vars: { mount: string; role: string }) => {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useRotateSecretId();
    return hooks.mutationFn!(vars) as Promise<string>;
  };
  const kinds = () => fetchBao.mock.calls.map(([request]) => request.method ?? (request.list ? "LIST" : "GET"));

  it("destroys every accessor that existed before the new SecretID", async () => {
    fetchBao.mockResolvedValueOnce({ data: { keys: ["old-1", "old-2"] } })
      .mockResolvedValueOnce({ data: { secret_id: "sid", secret_id_accessor: "new" } })
      .mockResolvedValue(null);
    await expect(rotate({ mount: "approle", role: "api" })).resolves.toBe("sid");
    const destroyed = fetchBao.mock.calls.filter(([request]) => request.path.endsWith("/secret-id-accessor/destroy"));
    expect(destroyed.map(([request]) => (request.body as { secret_id_accessor: string }).secret_id_accessor)).toEqual(["old-1", "old-2"]);
    expect(kinds()).toEqual(["LIST", "POST", "POST", "POST"]);
  });

  it("rethrows a non-404 LIST error without creating a SecretID", async () => {
    fetchBao.mockRejectedValueOnce(new BaoError(403, ["denied"]));
    await expect(rotate({ mount: "approle", role: "api" })).rejects.toThrow("denied");
    expect(kinds()).toEqual(["LIST"]);
  });

  it("rejects when destroying an old accessor fails", async () => {
    fetchBao.mockResolvedValueOnce({ data: { keys: ["old-1"] } })
      .mockResolvedValueOnce({ data: { secret_id: "sid", secret_id_accessor: "new" } })
      .mockRejectedValueOnce(new BaoError(503, ["sealed"]));
    await expect(rotate({ mount: "approle", role: "api" })).rejects.toThrow("sealed");
  });

  it("fails closed on a malformed accessor list", async () => {
    fetchBao.mockResolvedValueOnce({ data: { secret_id_accessors: ["old"] } });
    await expect(rotate({ mount: "approle", role: "api" })).rejects.toThrow(/invalid SecretID accessor list/);
    expect(fetchBao).toHaveBeenCalledTimes(1);
  });

  it("checks the role after an empty LIST response before creating", async () => {
    fetchBao.mockRejectedValueOnce(new BaoError(404, ["empty list"]))
      .mockResolvedValueOnce({ data: {} })
      .mockResolvedValueOnce({ data: { secret_id: "sid", secret_id_accessor: "new" } });
    await expect(rotate({ mount: "approle", role: "api" })).resolves.toBe("sid");
    expect(kinds()).toEqual(["LIST", "GET", "POST"]);
  });

  it("does not create a SecretID when the role is missing", async () => {
    fetchBao.mockRejectedValueOnce(new BaoError(404, ["empty list"])).mockRejectedValueOnce(new BaoError(404, ["role missing"]));
    await expect(rotate({ mount: "approle", role: "api" })).rejects.toThrow("role missing");
    expect(fetchBao).toHaveBeenCalledTimes(2);
  });
});
