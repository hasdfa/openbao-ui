import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 320, height: 844 } });

test.beforeEach(async ({ page }) => {
  const login = await page.request.post("/ui2/api/auth/login", {
    data: { method: "token", token: process.env.E2E_TOKEN ?? "root" },
  });
  expect(login.status()).toBe(200);
});

test("mobile navigation contains focus and yields Escape to nested dialogs", async ({ page }) => {
  await page.goto("/ui2");
  const opener = page.getByRole("button", { name: "Open navigation" });
  await opener.focus();
  await page.keyboard.press("Enter");
  const drawer = page.getByRole("dialog", { name: "Navigation" });
  const close = drawer.getByRole("button", { name: "Close navigation" });
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(drawer.getByRole("button", { name: "Sign out" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();

  const workspace = drawer.getByRole("button", { name: /Workspace/ });
  await workspace.focus();
  await page.keyboard.press("Enter");
  const nested = page.getByRole("dialog", { name: "Switch namespace" });
  await expect(nested.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Command palette" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(nested).toHaveCount(0);
  await expect(workspace).toBeFocused();
  const search = drawer.getByRole("button", { name: /Search/ });
  await search.press("Enter");
  await expect(page.getByRole("combobox", { name: "Jump to" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
  await drawer.getByText("Signed in as", { exact: false }).last().click();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();

  await page.keyboard.press("Control+k");
  await expect(page.getByRole("combobox", { name: "Jump to" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();

  await opener.press("Enter");
  await close.press("Enter");
  await expect(opener).toBeFocused();
  await opener.press("Enter");
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Guides", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Guides", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Integration guides" })).toBeVisible();
});

test("guide tabs, AppRole actions and long environment names fit at 320px", async ({ page }) => {
  const label = "IntegrationEnvironment".repeat(8);
  await page.route("**/api/labels?*", (route) => route.fulfill({
    json: { labels: [{ scope: "environment", ref: "secret/", label }] },
  }));
  await page.goto("/ui2/guides");
  const environment = page.getByRole("combobox", { name: "Environment" });
  await expect(environment).toContainText(label);
  await page.getByRole("button", { name: "AppRole", exact: true }).click();
  const create = page.getByRole("button", { name: "Create it for me" });
  const intro = page.getByText(/^Run once as an admin/);
  const setup = await intro.boundingBox();
  const action = await create.boundingBox();
  expect(action!.y).toBeGreaterThanOrEqual(setup!.y + setup!.height);
  await expect(create).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Copy", exact: true }).first()).toBeInViewport({ ratio: 1 });
  const tabs = page.getByRole("tab");
  const bottoms = await tabs.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().bottom));
  expect((await page.getByRole("tabpanel").boundingBox())!.y).toBeGreaterThanOrEqual(Math.max(...bottoms));
  expect(await page.locator("main").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.getByRole("tab", { name: "Agent" }).press("Enter");
  await expect(page.getByRole("tab", { name: "Agent" })).toHaveAttribute("aria-selected", "true");
});

test("preferences fit at 320px and select menus support keyboard changes", async ({ page }) => {
  await page.goto("/ui2/settings/preferences");
  const json = page.getByRole("button", { name: "JSON", exact: true });
  const editorCard = json.locator("xpath=ancestor::section");
  expect(await editorCard.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await json.press("Enter");
  await expect(json).toHaveAttribute("aria-pressed", "true");
  const toast = page.getByRole("combobox", { name: "Toast duration" });
  await toast.press("Enter");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(toast).toHaveText("10 seconds");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("combobox", { name: "Audit log refresh" })).toBeFocused();
  await page.reload();
  await expect(toast).toHaveText("10 seconds");
});

test("policy navigation keeps the desktop inset and guards the mobile draft", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/ui2/access");
  const create = page.getByRole("button", { name: "New policy" });
  await expect(create).toBeVisible();
  expect(await create.evaluate((el) =>
    el.getBoundingClientRect().left - el.parentElement!.getBoundingClientRect().left,
  )).toBeGreaterThanOrEqual(24);
  await page.setViewportSize({ width: 320, height: 844 });
  await create.click();
  await expect(create).toBeHidden();
  const name = page.getByLabel("Policy name");
  await name.fill("synthetic-policy");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: /Search/ }).press("Enter");
  await page.getByRole("combobox", { name: "Jump to" }).fill("Access · Policies");
  await page.getByRole("combobox", { name: "Jump to" }).press("Enter");
  await expect(page.getByRole("dialog", { name: "Command palette" })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Discard unsaved changes?" })).toHaveCount(0);
  await page.getByRole("link", { name: "Guides", exact: true }).press("Enter");
  const confirm = page.getByRole("dialog", { name: "Discard unsaved changes?" });
  await expect(confirm.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Guides", exact: true })).toBeFocused();
  await page.getByRole("button", { name: /Search/ }).press("Enter");
  await page.getByRole("combobox", { name: "Jump to" }).fill("Settings · Profile");
  await page.getByRole("combobox", { name: "Jump to" }).press("Enter");
  await expect(confirm.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(page).toHaveURL(/\/ui2\/access$/);
  await page.keyboard.press("Escape");
  await expect(name).toHaveValue("synthetic-policy");
});

test("long token role names fit inside the create dialog at 320px", async ({ page }) => {
  const role = "SyntheticTokenRole".repeat(8);
  await page.route("**/api/bao/auth/token/roles?*", (route) =>
    route.fulfill({ json: { data: { keys: [role] } } }),
  );
  await page.goto("/ui2/access/tokens");
  await page.getByRole("button", { name: "Create token" }).click();
  const dialog = page.getByRole("dialog", { name: "Create token" });
  await dialog.getByRole("combobox", { name: "Role (optional)" }).click();
  await page.getByRole("option", { name: role, exact: true }).click();
  const bounds = await dialog.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("MFA enforcement selectors follow the name field in keyboard order", async ({ page }) => {
  await page.goto("/ui2/access/mfa");
  await page.getByRole("button", { name: "New enforcement" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("combobox", { name: "MFA method", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("combobox", { name: "Apply to auth mount (accessor)", exact: true })).toBeFocused();
});
