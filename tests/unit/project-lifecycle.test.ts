import { onlineManager, QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/bao-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/bao-client")>(),
  baoFetch: vi.fn(),
}));

import { baoFetch, BaoError } from "@/lib/bao-client";
import {
  deleteProjectTrees,
  discoverProjects,
  listProjectSecretPaths,
  projectsDeletable,
} from "@/lib/projects";

const fetchBao = vi.mocked(baoFetch);
beforeEach(() => vi.resetAllMocks());

describe("listProjectSecretPaths", () => {
  it("walks nested folders and returns leaf secret paths", async () => {
    fetchBao
      .mockResolvedValueOnce({ data: { keys: ["config", "db/"] } })
      .mockResolvedValueOnce({ data: { keys: ["password"] } });
    await expect(listProjectSecretPaths("payments", { mount: "prod", v2: true }, "team"))
      .resolves.toEqual(["payments/config", "payments/db/password"]);
    expect(fetchBao).toHaveBeenNthCalledWith(1, {
      path: "prod/metadata/payments",
      namespace: "team",
      list: true,
    });
    expect(fetchBao).toHaveBeenNthCalledWith(2, {
      path: "prod/metadata/payments/db",
      namespace: "team",
      list: true,
    });
  });

  it("treats a missing folder as empty", async () => {
    fetchBao.mockRejectedValue(new BaoError(404, ["missing"]));
    await expect(listProjectSecretPaths("ghost", { mount: "prod", v2: true }, "")).resolves.toEqual([]);
  });
});

describe("deleteProjectTrees", () => {
  it("deletes listed secrets with create-only-safe 404s ignored", async () => {
    fetchBao
      .mockResolvedValueOnce({ data: { keys: ["config"] } })
      .mockRejectedValueOnce(new BaoError(404, ["already gone"]))
      .mockResolvedValueOnce({ data: { keys: ["token"] } })
      .mockResolvedValueOnce({});
    await deleteProjectTrees(
      "api",
      [{ mount: "dev", v2: true }, { mount: "prod", v2: false }],
      "team",
    );
    expect(fetchBao).toHaveBeenCalledWith({
      path: "dev/metadata/api/config",
      method: "DELETE",
      namespace: "team",
    });
    expect(fetchBao).toHaveBeenCalledWith({
      path: "prod/api/token",
      method: "DELETE",
      namespace: "team",
    });
  });

  it("stops on a denied delete and keeps later environments untouched", async () => {
    fetchBao
      .mockResolvedValueOnce({ data: { keys: ["config"] } })
      .mockRejectedValueOnce(new BaoError(403, ["denied"]));
    await expect(deleteProjectTrees("api", [{ mount: "prod", v2: true }, { mount: "later", v2: true }], ""))
      .rejects.toThrow(/prod/);
    expect(fetchBao.mock.calls.some(([req]) => String(req.path).includes("later"))).toBe(false);
  });
});

describe("discoverProjects", () => {
  const two = [{ mount: "dev", v2: true }, { mount: "prod", v2: true }];
  function byPath(handlers: Record<string, () => unknown>) {
    fetchBao.mockImplementation(async (req) => {
      const handler = handlers[req.path];
      if (!handler) throw new Error(`unexpected ${req.path}`);
      return handler() as never;
    });
  }
  const devKeys = () => ({ data: { keys: ["payments/", "readme"] } });

  it("treats a 404 as an empty mount and ignores non-folder keys", async () => {
    byPath({
      "dev/metadata": devKeys,
      "prod/metadata": () => { throw new BaoError(404, []); },
    });
    const { byProject, unlisted } = await discoverProjects(two, "ns");
    expect([...byProject]).toEqual([["payments", ["dev"]]]);
    expect(unlisted).toEqual([]);
  });

  it("reports a 403 as denied and keeps the other mount's projects", async () => {
    byPath({
      "dev/metadata": devKeys,
      "prod/metadata": () => { throw new BaoError(403, ["permission denied"]); },
    });
    const { byProject, unlisted } = await discoverProjects(two, "ns");
    expect([...byProject]).toEqual([["payments", ["dev"]]]);
    expect(unlisted).toEqual([{ mount: "prod", denied: true, detail: "permission denied" }]);
  });

  it("reports server and network failures, sorted by mount", async () => {
    byPath({
      "dev/metadata": devKeys,
      "prod/metadata": () => { throw new BaoError(500, ["internal error"]); },
      "net/metadata": () => { throw new TypeError("fetch failed"); },
    });
    const { unlisted } = await discoverProjects(
      [...two, { mount: "net", v2: true }],
      "ns",
    );
    expect(unlisted).toEqual([
      { mount: "net", denied: false, detail: "fetch failed" },
      { mount: "prod", denied: false, detail: "internal error" },
    ]);
  });

  it("rethrows a 401 so the session goes to sign-in", async () => {
    const expired = new BaoError(401, ["expired"]);
    byPath({
      "dev/metadata": devKeys,
      "prod/metadata": () => { throw expired; },
    });
    await expect(discoverProjects(two, "ns")).rejects.toBe(expired);
  });

  it("lists a v1 mount at its root", async () => {
    byPath({ prod: () => ({ data: { keys: ["api/"] } }) });
    const { byProject } = await discoverProjects([{ mount: "prod", v2: false }], "ns");
    expect([...byProject]).toEqual([["api", ["prod"]]]);
    expect(fetchBao).toHaveBeenCalledWith({ path: "prod", namespace: "ns", list: true });
  });

  it("returns nothing for zero mounts without calling OpenBao", async () => {
    const { byProject, unlisted } = await discoverProjects([], "ns");
    expect(byProject.size).toBe(0);
    expect(unlisted).toEqual([]);
    expect(fetchBao).not.toHaveBeenCalled();
  });

  it("treats constructor/ and __proto__/ as ordinary folders", async () => {
    byPath({ "dev/metadata": () => ({ data: { keys: ["constructor/", "__proto__/", "payments/"] } }) });
    const { byProject, unlisted } = await discoverProjects([{ mount: "dev", v2: true }], "ns");
    expect(byProject.get("constructor")).toEqual(["dev"]);
    expect(byProject.get("__proto__")).toEqual(["dev"]);
    expect(byProject.get("payments")).toEqual(["dev"]);
    expect(unlisted).toEqual([]);
  });
});

describe("projectsDeletable", () => {
  const kv2 = (accessor: string) => ({ type: "kv", accessor, options: { version: "2" } });
  const denied = [{ mount: "prod", denied: true, detail: "permission denied" }];
  const discovery = (unlisted: typeof denied) => ({ byProject: new Map(), unlisted });
  const key = (last: string) => ["project-folders", "ns", last];

  function seeded(prod = kv2("kv_prod")) {
    const qc = new QueryClient();
    qc.setQueryData(["mounts", "ns"], { "dev/": kv2("kv_dev"), "prod/": prod });
    return qc;
  }

  it("is true when mounts and discovery succeeded with nothing unlisted", () => {
    const qc = seeded();
    qc.setQueryData(key("dev:2:kv_dev,prod:2:kv_prod"), discovery([]));
    expect(projectsDeletable(qc, "ns")).toBe(true);
  });

  it("is false while offline, so a delete can't queue until reconnect", () => {
    const qc = seeded();
    qc.setQueryData(key("dev:2:kv_dev,prod:2:kv_prod"), discovery([]));
    onlineManager.setOnline(false);
    try {
      expect(projectsDeletable(qc, "ns")).toBe(false);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it("is false while any mount is unlisted", () => {
    const qc = seeded();
    qc.setQueryData(key("dev:2:kv_dev,prod:2:kv_prod"), discovery(denied));
    expect(projectsDeletable(qc, "ns")).toBe(false);
  });

  it("is false during a refetch and reads the refetched result at once", async () => {
    const qc = seeded();
    const queryKey = key("dev:2:kv_dev,prod:2:kv_prod");
    qc.setQueryData(queryKey, discovery([]));
    let resolve!: (v: ReturnType<typeof discovery>) => void;
    const first = qc.fetchQuery({
      queryKey,
      queryFn: () => new Promise<ReturnType<typeof discovery>>((r) => { resolve = r; }),
    });
    expect(projectsDeletable(qc, "ns")).toBe(false);
    resolve(discovery(denied));
    await first;
    expect(projectsDeletable(qc, "ns")).toBe(false);
    await qc.fetchQuery({ queryKey, queryFn: async () => discovery([]) });
    expect(projectsDeletable(qc, "ns")).toBe(true);
  });

  it("is false when a mount changed KV version since discovery", () => {
    const qc = seeded(kv2("kv_new"));
    qc.setQueryData(key("dev:2:kv_dev,prod:1:kv_new"), discovery([]));
    expect(projectsDeletable(qc, "ns")).toBe(false);
  });

  it("is false when a mount was replaced at the same path and version", () => {
    const qc = seeded(kv2("kv_new"));
    qc.setQueryData(key("dev:2:kv_dev,prod:2:kv_old"), discovery([]));
    expect(projectsDeletable(qc, "ns")).toBe(false);
  });

  it("is false with no mounts entry or a failed mounts query", async () => {
    expect(projectsDeletable(new QueryClient(), "ns")).toBe(false);
    const qc = new QueryClient();
    await qc
      .fetchQuery({ queryKey: ["mounts", "ns"], queryFn: () => Promise.reject(new Error("down")), retry: false })
      .catch(() => {});
    expect(projectsDeletable(qc, "ns")).toBe(false);
  });
});
