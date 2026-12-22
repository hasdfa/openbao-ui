import { afterEach, describe, expect, it, vi } from "vitest";

// Runs only against databases you point it at, e.g.
// UI_STORE_TEST_URLS="postgres://u:p@localhost/db mysql://u:p@localhost/db" pnpm test
const urls = (process.env.UI_STORE_TEST_URLS ?? "").split(/\s+/).filter(Boolean);

afterEach(async () => {
  await (await import("@/lib/db")).__closeDb();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("UI store with UI_DB_URL", () => {
  it("rejects an unsupported scheme without echoing the URL", async () => {
    vi.stubEnv("UI_DB_URL", "redis://user:secret@host/0");
    const store = await import("@/lib/db");
    await expect(store.getConfig("ui")).rejects.toThrow(/unsupported scheme "redis"/);
    await expect(store.getConfig("ui")).rejects.not.toThrow(/secret/);
  });

  describe.each(urls.length ? urls : [])("%s", (url) => {
    it("round-trips labels and config like the SQLite store", async () => {
      vi.stubEnv("UI_DB_URL", url);
      const store = await import("@/lib/db");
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

    it("keeps keys of any length intact", async () => {
      vi.stubEnv("UI_DB_URL", url);
      const store = await import("@/lib/db");
      const ns = `long-${Date.now()}-${"n".repeat(400)}`;
      const ref = (tail: string) => `${"r".repeat(1000)}${tail}`;
      await store.upsertLabel({ namespace: ns, scope: "project", ref: ref("a"), label: "A" });
      await store.upsertLabel({ namespace: ns, scope: "project", ref: ref("b"), label: "B" });
      expect((await store.listLabels(ns)).map((l) => [l.ref, l.label])).toEqual([[ref("a"), "A"], [ref("b"), "B"]]);
      await store.setConfig(`k::${ns}`, { big: "x".repeat(100_000) });
      expect((await store.getConfig<{ big: string }>(`k::${ns}`))?.big).toHaveLength(100_000);
    });

    it("serializes concurrent config patches instead of losing one", async () => {
      vi.stubEnv("UI_DB_URL", url);
      const store = await import("@/lib/db");
      const key = `patch::${Date.now()}`;
      await Promise.all(
        Array.from({ length: 20 }, (_, i) => store.updateConfig<Record<string, number>>(key, (c) => ({ ...c, [`k${i}`]: i }))),
      );
      expect(Object.keys((await store.getConfig<Record<string, number>>(key)) ?? {})).toHaveLength(20);
    });
  });
});
