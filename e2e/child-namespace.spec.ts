import { expect, test, type Page } from "@playwright/test";

const TOKEN = process.env.E2E_TOKEN ?? "root";
const raw = process.env.E2E_INVASIVE_MODE === "raw";

// Set before the create request, so cleanup runs even if the response is lost.
let created: string | undefined;

const call = (page: Page, path: string, method = "GET", data?: object) =>
  page.evaluate(async ({ path, method, data }) => {
    const res = await fetch("/ui2/api/" + path, {
      method,
      headers: { "content-type": "application/json", "x-vault-namespace": "" },
      body: data ? JSON.stringify(data) : undefined,
    });
    return res.status;
  }, { path, method, data });

test.afterEach(async ({ page }, testInfo) => {
  testInfo.setTimeout(testInfo.timeout + 60_000);
  if (!created) return;
  const ns = created;
  created = undefined;
  await page.goto("/ui2/login");
  // Login can 502 while OpenBao is busy; retry so a transient error does not skip the cleanup.
  await expect.poll(() => call(page, "auth/login", "POST", { method: "token", token: TOKEN }), { timeout: 30_000 }).toBe(200);
  const path = `bao/sys/namespaces/${ns}`;
  // OpenBao deletes namespaces asynchronously, so resend DELETE (retrying 5xx) until GET is 404.
  await expect.poll(async () => {
    const del = await call(page, path, "DELETE");
    if (del >= 400 && del < 500 && del !== 404) return `DELETE ${del}`;
    return `GET ${await call(page, path)}`;
  }, { timeout: 30_000, intervals: [500, 1_000, 2_000] }).toBe("GET 404");
});

test("built-in mounts of a child namespace link where they do in root", async ({ page }) => {
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  const ns = `builtins-${crypto.randomUUID()}`;
  created = ns;
  expect(await call(page, `bao/sys/namespaces/${ns}`, "POST", {})).toBe(200);

  await page.getByRole("button", { name: /^Workspace/ }).click();
  await page.getByPlaceholder("enter namespace path…").fill(ns);
  await page.getByRole("button", { name: "Go" }).click();
  await page.getByRole("link", { name: "Secrets" }).click();
  if (!raw) await page.getByRole("button", { name: /Other secret engines/ }).click();

  for (const [type, href] of [
    ["ns_cubbyhole", "/ui2/secrets/cubbyhole"],
    ["ns_identity", "/ui2/access/identity"],
    ["ns_system", "/ui2/operations"],
  ]) {
    await expect(page.locator(`a[href="${href}"]`).filter({ hasText: type })).toBeVisible();
  }
  await expect(page.getByText("UI coming soon")).toHaveCount(0);

  await page.locator('a[href="/ui2/secrets/cubbyhole"]').filter({ hasText: "ns_cubbyhole" }).click();
  await expect(page).toHaveURL(/\/ui2\/secrets\/cubbyhole$/);
  await expect(page.getByText("Per-token private storage. Select a secret, or create one.")).toBeVisible();

  await page.goto("/ui2/secrets/identity");
  await expect(page).toHaveURL(/\/ui2\/access\/identity$/);
  await page.goto("/ui2/secrets/sys");
  await expect(page).toHaveURL(/\/ui2\/operations$/);

  await page.goto("/ui2/access/auth");
  await expect(page.getByRole("button").filter({ hasText: "token/" })).toContainText("ns_token");
});
