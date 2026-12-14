import { expect, test } from "@playwright/test";

const TOKEN = process.env.E2E_TOKEN ?? "root";

// Runs against a UI started with OPENBAO_UI_INVASIVE_MODE=raw (the UI-only image's default).
test("raw mode shows engines as they are and drops the managed features", async ({ page }) => {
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

  await page.goto("/ui2/access");
  await expect(page.getByRole("link", { name: "Policies" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Team" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Project credentials" })).toHaveCount(0);

  for (const path of ["access/team", "access/project-credentials", "secrets/projects"]) {
    expect((await page.goto(`/ui2/${path}`))?.status(), path).toBe(404);
  }
  const apis = ["access-roles", "role-templates", "project-credentials", "onboarding"];
  const statuses = await page.evaluate(
    (names) => Promise.all(names.map(async (n) => (await fetch(`/ui2/api/${n}`)).status)),
    apis,
  );
  expect(statuses).toEqual(apis.map(() => 404));
});
