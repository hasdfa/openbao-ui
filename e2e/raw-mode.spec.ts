import { expect, test } from "@playwright/test";

const TOKEN = process.env.E2E_TOKEN ?? "root";

// The default `pnpm e2e` stack is managed, so this needs a UI started in raw mode.
test.skip(process.env.E2E_INVASIVE_MODE !== "raw", "Requires a UI running with OPENBAO_UI_INVASIVE_MODE=raw");

test("raw mode shows engines as they are and drops the managed features", async ({ page }) => {
  const apis = ["access-roles", "role-templates", "project-credentials", "onboarding"];
  const managedCalls: string[] = [];
  page.on("request", (r) => {
    if (apis.some((n) => new URL(r.url()).pathname === `/ui2/api/${n}`)) managedCalls.push(r.url());
  });

  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.getByRole("link", { name: "Secrets" }).click();
  await expect(page.locator('a[href="/ui2/secrets/secret"]')).toContainText("secret/");
  // Non-KV engines sit in the same list, not behind a disclosure.
  await expect(page.locator('a[href="/ui2/secrets/cubbyhole"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Enable KV engine" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New project" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Projects" })).toHaveCount(0);

  // A nested mount path is enabled, opened and disabled under its real name.
  const mount = `team/raw-${Date.now()}`;
  await page.getByRole("button", { name: "Enable KV engine" }).click();
  // `<mount>/tune` is OpenBao's tuning endpoint for an existing mount, not a new mount.
  await page.getByPlaceholder("secret", { exact: true }).fill("secret/tune");
  await page.getByRole("button", { name: "Enable engine" }).click();
  await expect(page.getByText("cannot end in /tune")).toBeVisible();
  await page.getByPlaceholder("secret", { exact: true }).fill(mount);
  // A description goes to the mount itself; raw mode must not also store a UI label.
  await page.getByPlaceholder("What this engine holds").fill("raw mode e2e");
  const labelWrites: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PUT" && new URL(r.url()).pathname === "/ui2/api/labels") labelWrites.push(r.url());
  });
  await page.getByRole("button", { name: "Enable engine" }).click();
  await expect(page.getByText("KV engine enabled")).toBeVisible();
  expect(labelWrites).toEqual([]);
  // The browser must list the nested mount itself, not treat `team` as the mount.
  const listed = page.waitForRequest((r) => new URL(r.url()).pathname === `/ui2/api/bao/${mount}/metadata/`);
  await page.locator(`a[href="/ui2/secrets/${mount}"]`).click();
  await listed;
  await expect(page.getByRole("button", { name: "Switch environment" })).toContainText(mount);
  await expect(page.getByRole("button", { name: "New secret" })).toBeVisible();
  await page.goto("/ui2/secrets");
  await page.getByRole("button", { name: `Disable ${mount}/` }).click();
  await page.locator("#confirm-input").fill(mount);
  await page.getByRole("button", { name: "Disable engine" }).click();
  await expect(page.locator(`a[href="/ui2/secrets/${mount}"]`)).toHaveCount(0);

  await page.goto("/ui2/access");
  await expect(page.getByRole("link", { name: "Policies" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Team" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Project credentials" })).toHaveCount(0);

  for (const path of ["access/team", "access/project-credentials", "secrets/projects"]) {
    await page.goto(`/ui2/${path}`);
    await expect(page.getByText("Not available in raw mode"), path).toBeVisible();
  }
  await page.goto("/ui2/guides");
  await expect(page.getByRole("heading", { name: "Integration guides" })).toBeVisible();
  await page.getByRole("button", { name: "AppRole", exact: true }).click();
  await expect(page.getByText("1. Create the app identity")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create it for me" })).toHaveCount(0);
  await page.goto("/ui2/access/auth");
  await expect(page.getByRole("button", { name: "Enable method" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Set up Google sign-in" })).toHaveCount(0);
  // Nothing left on screen in raw mode may still ask for managed data.
  await page.waitForLoadState("networkidle");
  expect(managedCalls).toEqual([]);

  const statuses = await page.evaluate(
    (names) => Promise.all(names.map(async (n) => (await fetch(`/ui2/api/${n}`)).status)),
    apis,
  );
  expect(statuses).toEqual(apis.map(() => 404));
});
