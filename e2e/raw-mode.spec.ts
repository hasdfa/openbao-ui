import { expect, test, type Page } from "@playwright/test";

const TOKEN = process.env.E2E_TOKEN ?? "root";

// As the signed-in user, through the BFF (the session cookie only goes with browser requests).
const bao = (page: Page, method: string, path: string, body?: unknown) =>
  page.evaluate(
    async ([m, p, b]) =>
      (await fetch(`/ui2/api/bao/${p}`, { method: m, headers: { "Content-Type": "application/json" }, body: b ?? undefined })).status,
    [method, path, body === undefined ? null : JSON.stringify(body)] as const,
  );

// The default `pnpm e2e` stack is managed, so this needs a UI started in raw mode.
test.skip(process.env.E2E_INVASIVE_MODE !== "raw", "Requires a UI running with OPENBAO_UI_INVASIVE_MODE=raw");

test("raw mode shows engines as they are and drops the managed features", async ({ page }) => {
  test.setTimeout(90_000); // ~20 pages, each compiled on first visit against a cold `next dev`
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
  await expect(page.getByRole("link", { name: "Structure" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Compare" })).toHaveCount(0);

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
  const f = `plain-${Date.now()}`;
  try {
    await page.getByRole("button", { name: "Enable engine" }).click();
    await expect(page.getByText("KV engine enabled")).toBeVisible();
    expect(labelWrites).toEqual([]);
    // The browser must list the nested mount itself, not treat `team` as the mount.
    const listed = page.waitForRequest((r) => new URL(r.url()).pathname === `/ui2/api/bao/${mount}/metadata/`);
    await page.locator(`a[href="/ui2/secrets/${mount}"]`).click();
    await listed;
    // The KV browser is the plain path: no project or environment reading of it.
    const newSecret = page.getByRole("button", { name: "New secret", exact: true });
    const header = page.locator("header").filter({ has: newSecret });
    const crumb = (path: string) => header.locator(`a[href="/ui2/secrets/${path}"]`);
    const current = header.locator('[aria-current="page"]');
    await expect(page.getByRole("button", { name: "Switch environment" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Switch project" })).toHaveCount(0);
    await expect(crumb(mount)).toHaveText(mount);
    await expect(page.getByText("This engine is empty")).toBeVisible();
    await expect(page.getByText("This environment is empty")).toHaveCount(0);

    // A secret created with a nested name opens in its own folder; its folders are crumbs.
    await newSecret.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByPlaceholder("key").first().fill("user");
    await dialog.getByPlaceholder("value").first().fill("app");
    // A dot segment would be written under one path and opened under another.
    await page.fill("#secret-name", `./${f}/nested/db`);
    await dialog.getByRole("button", { name: "Create secret" }).click();
    await expect(dialog.getByText("Path segments cannot be . or ..")).toBeVisible();
    await page.fill("#secret-name", `${f}/nested/db`);
    await dialog.getByRole("button", { name: "Create secret" }).click();
    await expect(crumb(`${mount}/${f}`)).toBeVisible();
    await expect(crumb(`${mount}/${f}/nested`)).toBeVisible();
    await expect(current).toHaveText("db");
    // The list and New secret follow it there, not the folder the dialog was opened in.
    await expect(page).toHaveURL(new RegExp(`/ui2/secrets/${mount}/${f}/nested\\?secret=`));
    // Back at the root while that listing is still fresh, a second nested create must show up there.
    await crumb(mount).click();
    await expect(page).toHaveURL(`/ui2/secrets/${mount}`);
    await expect(current).toHaveCount(0);
    await newSecret.click();
    await dialog.getByPlaceholder("key").first().fill("user");
    await dialog.getByPlaceholder("value").first().fill("app");
    // A leading slash is the same path.
    await page.fill("#secret-name", `/${f}/nested/db2`);
    await dialog.getByRole("button", { name: "Create secret" }).click();
    await expect(current).toHaveText("db2");
    await expect(page.getByRole("button", { name: /^db2/ })).toBeVisible();

    // Ten folders whose crumbs wrap to many rows on a phone.
    const deep = `${f}/${["deploy", "billing-service", "production", "eu-west-1", "cluster-blue", "payments", "platform", "release-2026", "component-api"].join("/")}/db`;
    for (const path of [
      `${mount}/data/${f}/prod/payments/db`,
      `${mount}/data/${f}/dev/payments/db`,
      `${mount}/data/${f}/same`,
      `${mount}/data/${deep}`,
      `secret/data/${f}/prod/payments/db`,
      // Next leaves a catch-all of exactly `__PAGE__` out of the route params.
      `secret/data/__PAGE__/${f}`,
    ]) {
      expect(await bao(page, "POST", path, { data: { user: "app" } }), path).toBe(200);
    }

    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const copied = async () => {
      await header.getByRole("button", { name: "Copy", exact: true }).click();
      return page.evaluate(() => navigator.clipboard.readText());
    };

    // Deep in the mount: nothing is read from another mount or from this mount's root.
    const strayReads: string[] = [];
    const record = (r: { url(): string }) => {
      const { pathname } = new URL(r.url());
      if (pathname.startsWith("/ui2/api/bao/secret/") || pathname === `/ui2/api/bao/${mount}/metadata/`) {
        strayReads.push(r.url());
      }
    };
    page.on("request", record);
    await page.goto(`/ui2/secrets/${mount}/${f}/prod/payments?with=secret`);
    await expect(crumb(mount)).toBeVisible();
    await expect(crumb(`${mount}/${f}/prod`)).toBeVisible();
    await expect(crumb(`${mount}/${f}/prod/payments`)).toBeVisible();
    for (const name of ["Switch project", "Switch environment", "Environments shown side by side"]) {
      await expect(page.getByRole("button", { name }), name).toHaveCount(0);
    }
    await expect(page.getByRole("columnheader", { name: "Value", exact: true })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "secret", exact: true })).toHaveCount(0);
    await expect(page.getByText("This path in")).toHaveCount(0);
    await page.getByRole("button", { name: /^db/ }).click();
    await expect(current).toHaveText("db");
    await expect(page.getByText("version 1", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Compare" })).toHaveCount(0);
    expect(await copied()).toBe(`${mount}/${f}/prod/payments/db`);

    // A shared link with stray slashes opens the secret in its own folder, by its real path,
    // and never lists the mount root on the way there.
    await page.goto(`/ui2/secrets/${mount}?secret=/${f}/dev//payments/db/`);
    await expect(page).toHaveURL(
      `/ui2/secrets/${mount}/${f}/dev/payments?${new URLSearchParams({ secret: `${f}/dev/payments/db` })}`,
    );
    await expect(page.getByRole("button", { name: /^db/ })).toBeVisible();
    await expect(crumb(`${mount}/${f}`)).toBeVisible();
    await expect(crumb(`${mount}/${f}/dev`)).toBeVisible();
    await expect(crumb(`${mount}/${f}/dev/payments`)).toBeVisible();
    await expect(current).toHaveText("db");
    await expect(header.locator('a[href$="/payments/db"]')).toHaveCount(0);
    expect(await copied()).toBe(`${mount}/${f}/dev/payments/db`);
    await expect(page.getByText("version 1", { exact: true })).toBeVisible();
    // "version 1" is metadata; the field proves the secret's data loaded too.
    await expect(page.getByRole("button", { name: "Show user", exact: true })).toBeVisible();
    await page.waitForLoadState("networkidle");
    page.off("request", record);
    expect(strayReads).toEqual([]);

    // A missing secret below a secret of the same name: that name is still the folder.
    await page.goto(`/ui2/secrets/${mount}?secret=${f}/same/db`);
    await expect(page).toHaveURL(new RegExp(`/ui2/secrets/${mount}/${f}/same\\?secret=`));
    await expect(crumb(`${mount}/${f}/same`)).toBeVisible();
    await expect(current).toHaveText("db");
    // Shown only once the folder's LIST has settled (OpenBao answers 404 after a retry).
    await expect(page.getByText("Nothing at this path yet")).toBeVisible();
    await expect(page.getByRole("button", { name: /^same/ })).toHaveCount(0);
    await newSecret.click();
    await expect(page.getByRole("dialog").getByText(`In folder /${f}/same`, { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");

    // `.` and `..` would make fetch read another path, so such a link selects nothing.
    await page.goto(`/ui2/secrets/${mount}?secret=${f}/./dev/payments/db`);
    await expect(page.locator(`a[href="/ui2/secrets/${mount}/${f}"]`)).toBeVisible();
    await expect(current).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/ui2/secrets/${mount}\\?secret=`));

    // A folder Next leaves out of the route params still opens, and does not blank the page.
    await page.goto(`/ui2/secrets/secret?secret=__PAGE__/${f}`);
    await expect(page).toHaveURL(new RegExp(`/ui2/secrets/secret/__PAGE__\\?secret=`));
    await expect(current).toHaveText(f);
    await expect(page.getByText("version 1", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: new RegExp(`^${f}`) })).toBeVisible();

    // `?secret=/` is no secret: the folder stays open.
    await page.goto(`/ui2/secrets/${mount}?secret=/`);
    await expect(page.locator(`a[href="/ui2/secrets/${mount}/${f}"]`)).toBeVisible();
    await expect(current).toHaveCount(0);
    await expect(page.getByRole("columnheader", { name: "Value", exact: true })).toBeVisible();

    // On a phone a deep path scrolls inside the header, so the open secret stays on screen.
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(`/ui2/secrets/${mount}?secret=${deep}`);
    await expect(current).toHaveText("db");
    await expect(page.getByText("version 1", { exact: true })).toBeInViewport();
    // Held sideways the header is capped by height too, so a value still fits.
    await page.setViewportSize({ width: 568, height: 320 });
    await expect(page.getByRole("button", { name: "Show user", exact: true })).toBeInViewport();
    await page.setViewportSize({ width: 1366, height: 900 });

    // A failed save names the mount, never a managed-mode label for it.
    await page.route("**/api/labels?*", (route) =>
      route.fulfill({ json: { labels: [{ scope: "environment", ref: `${mount}/`, label: "Raw Label" }] } }),
    );
    await page.goto(`/ui2/secrets/${mount}/${f}/prod/payments`);
    await page.getByRole("button", { name: "Add field to db" }).click();
    await page.getByLabel("New field name").fill("user");
    await page.getByLabel("Value", { exact: true }).fill("x");
    await page.getByRole("button", { name: "Save changes" }).click();
    // Exact text: the mount prefix, and no "Raw Label".
    await expect(page.getByRole("alert").filter({ hasText: "user already exists here." })).toHaveText(
      `${mount}: user already exists here.`,
    );
    await page.getByRole("button", { name: "Discard" }).click();
    await page.getByRole("button", { name: "Add field to db" }).click();
    await page.getByLabel("New field name").fill("token");
    await page.getByRole("button", { name: "Save changes" }).click();
    const noValue = page.getByRole("alert").filter({ hasText: "token has no value yet." });
    await expect(noValue).toBeVisible();
    await expect(noValue).not.toContainText("environment");
    await page.getByRole("button", { name: "Discard" }).click();
    await page.unroute("**/api/labels?*");

    await page.goto("/ui2/secrets");
    await page.getByRole("button", { name: `Disable ${mount}/` }).click();
    await page.locator("#confirm-input").fill(mount);
    await page.getByRole("button", { name: "Disable engine" }).click();
    await expect(page.locator(`a[href="/ui2/secrets/${mount}"]`)).toHaveCount(0);
  } finally {
    // Idempotent: a mount already disabled above, or a secret never written, is fine.
    // Each runs even when another fails.
    for (const path of [`secret/metadata/${f}/prod/payments/db`, `secret/metadata/__PAGE__/${f}`, `sys/mounts/${mount}`]) {
      expect.soft(await bao(page, "DELETE", path).catch(() => -1), path).toBe(204);
    }
  }

  await page.goto("/ui2/access");
  await expect(page.getByRole("link", { name: "Policies" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Team" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Project credentials" })).toHaveCount(0);

  for (const path of ["access/team", "access/project-credentials", "secrets/projects", "secrets/structure", "secrets/compare"]) {
    await page.goto(`/ui2/${path}`);
    await expect(page.getByText("Not available in raw mode"), path).toBeVisible();
  }
  // Even with a managed label on `secret/`, Guides names the engine by its path.
  await page.route("**/api/labels?*", (route) =>
    route.fulfill({ json: { labels: [{ scope: "environment", ref: "secret/", label: "Production" }] } }),
  );
  await page.goto("/ui2/guides");
  await expect(page.getByRole("heading", { name: "Integration guides" })).toBeVisible();
  await expect(page.getByLabel("KV engine").locator('option[value="secret"]')).toHaveText("secret");
  await page.unroute("**/api/labels?*");
  await expect(page.getByText("Environment", { exact: true })).toHaveCount(0);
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

test("raw mode: Enable KV engine checks the typed path", async ({ page }) => {
  test.setTimeout(90_000); // two sign-ins and three debounced checks
  const id = Date.now();
  const user = `rawop${id}`;
  const password = `pw-${id}`;
  const signInRoot = async () => {
    await page.context().clearCookies();
    await page.goto("/ui2/login");
    await page.fill("#token", TOKEN);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  };
  const isCaps = (r: { url(): string; method(): string }) =>
    r.method() === "POST" && new URL(r.url()).pathname === "/ui2/api/bao/sys/capabilities-self";

  await signInRoot();
  const userpass = await bao(page, "POST", "sys/auth/userpass", { type: "userpass" });
  expect([204, 400]).toContain(userpass); // 400: already enabled
  try {
    expect(
      await bao(page, "POST", `sys/policies/acl/${user}`, {
        policy:
          `path "sys/mounts" { capabilities = ["read"] }\n` +
          `path "sys/internal/ui/mounts" { capabilities = ["read"] }\n` +
          `path "sys/internal/ui/mounts/*" { capabilities = ["read"] }\n` +
          `path "sys/mounts/team${id}/*" { capabilities = ["update"] }\n`,
      }),
    ).toBe(204);
    expect(await bao(page, "POST", `auth/userpass/users/${user}`, { password, token_policies: user })).toBe(204);

    await page.context().clearCookies();
    await page.goto("/ui2/login");
    await page.selectOption("#method", "userpass");
    await page.fill("#username", user);
    await page.fill("#password", password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

    await page.goto("/ui2/secrets");
    await page.getByRole("button", { name: "Enable KV engine" }).click();
    const dialog = page.getByRole("dialog");
    const input = dialog.getByPlaceholder("secret", { exact: true });
    const submit = dialog.getByRole("button", { name: "Enable engine" });

    let caps = page.waitForResponse((r) => isCaps(r.request()) && r.request().postDataJSON()?.paths?.includes(`sys/mounts/other${id}`));
    await input.fill(`other${id}`);
    expect((await caps).status()).toBe(200);
    await expect(dialog.getByText(`This token is not allowed to enable an engine at other${id}/.`)).toBeVisible();
    await expect(submit).toBeDisabled();

    // a nested path under the granted prefix is checked as typed
    caps = page.waitForResponse((r) => isCaps(r.request()) && r.request().postDataJSON()?.paths?.includes(`sys/mounts/team${id}/x`));
    await input.fill(`team${id}/x`);
    const res = await caps;
    expect(res.status()).toBe(200);
    expect((await res.json()).data[`sys/mounts/team${id}/x`]).toContain("update");
    await expect(dialog.locator("form")).toHaveAttribute("aria-busy", "false"); // the answer has been applied
    await expect(submit).toBeEnabled();
    await expect(dialog.getByText("not allowed to enable an engine")).toHaveCount(0);

    // `<mount>/tune` is rejected locally and never asked about
    const tuneChecks: string[] = [];
    page.on("request", (r) => {
      if (isCaps(r) && r.postDataJSON()?.paths?.includes(`sys/mounts/team${id}/tune`)) tuneChecks.push(r.url());
    });
    await input.fill(`team${id}/tune`);
    await page.waitForTimeout(1000); // longer than the dialog's 400 ms debounce
    expect(tuneChecks).toEqual([]);
    await submit.click();
    await expect(dialog.getByText("cannot end in /tune")).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
  } finally {
    await signInRoot();
    // soft: one failed delete does not skip the rest
    const cleanup = [`auth/userpass/users/${user}`, `sys/policies/acl/${user}`];
    if (userpass === 204) cleanup.push("sys/auth/userpass");
    for (const path of cleanup) expect.soft(await bao(page, "DELETE", path), path).toBe(204);
  }
});
