import { afterEach, describe, expect, it, vi } from "vitest";

// Runs only against databases you point it at, e.g.
// UI_STORE_TEST_URLS="postgres://u:p@localhost/db mysql://u:p@localhost/db" pnpm test
const urls = (process.env.UI_STORE_TEST_URLS ?? "").split(/\s+/).filter(Boolean);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("ui-store with UI_DB_URL", () => {
  it("rejects an unsupported scheme without echoing the URL", async () => {
    vi.stubEnv("UI_DB_URL", "redis://user:secret@host/0");
    const store = await import("@/lib/ui-store");
    await expect(store.getConfig("ui")).rejects.toThrow(/unsupported scheme "redis"/);
    await expect(store.getConfig("ui")).rejects.not.toThrow(/secret/);
  });

  describe.each(urls.length ? urls : [])("%s", (url) => {
    it("round-trips labels and config like the SQLite store", async () => {
      vi.stubEnv("UI_DB_URL", url);
      const store = await import("@/lib/ui-store");
      const ns = `test-${Date.now()}`;

      await store.upsertLabel({ namespace: ns, scope: "environment", ref: "b/", label: "B", env_group: "prod" });
      await store.upsertLabel({ namespace: ns, scope: "environment", ref: "a/", label: "A" });
      await store.upsertLabel({ namespace: ns, scope: "workspace", ref: "team", label: "Team" });
      // Case-sensitive keys: a second row, not an overwrite.
      await store.upsertLabel({ namespace: ns, scope: "environment", ref: "A/", label: "Upper" });
      expect((await store.listLabels(ns, "environment")).map((l) => l.ref)).toEqual(["A/", "a/", "b/"]);
      expect((await store.listLabels(ns)).map((l) => l.scope)).toEqual(["environment", "environment", "environment", "workspace"]);

      await store.upsertLabel({ namespace: ns, scope: "environment", ref: "b/", label: "B2" });
      const [b] = (await store.listLabels(ns, "environment")).filter((l) => l.ref === "b/");
      expect(b).toMatchObject({ label: "B2", env_group: null });
      expect(typeof b.updated_at).toBe("number");

      expect(await store.upsertLabel({ namespace: ns, scope: "environment", ref: "b/", label: " " })).toBeNull();
      expect(await store.listLabels(ns, "environment")).toHaveLength(2);
      expect(await store.listLabels(`${ns}-other`)).toEqual([]);

      const key = `ui::${ns}`;
      expect(await store.getConfig(key)).toBeNull();
      await store.setConfig(key, { branding: { title: "Acme" } });
      await store.setConfig(key, { branding: { title: "Acme 2" }, list: [1, 2] });
      expect(await store.getConfig(key)).toEqual({ branding: { title: "Acme 2" }, list: [1, 2] });
    });
  });
});
