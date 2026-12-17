import { expect, test, type Page, type Request } from "@playwright/test";

const TOKEN = process.env.E2E_TOKEN ?? "root";

/**
 * Call OpenBao as the signed-in user, to set a test up or clean up after it.
 * Runs in the page: the session cookie is Secure, which only the browser sends
 * over http. `alsoFine` lists statuses beyond 2xx that the test can live with.
 */
async function bao(
  page: Page,
  method: "POST" | "DELETE",
  path: string,
  body?: unknown,
  alsoFine: number[] = [],
) {
  const status = await page.evaluate(
    async ([m, p, b]) =>
      (
        await fetch(`/ui2/api/bao/${p}`, {
          method: m,
          headers: b ? { "Content-Type": "application/json" } : undefined,
          body: b ?? undefined,
        })
      ).status,
    [method, path, body === undefined ? null : JSON.stringify(body)] as const,
  );
  expect(status < 300 || alsoFine.includes(status), `${method} ${path} -> ${status}`).toBeTruthy();
  return status;
}

/** Sign in afresh: with the root token, or as a userpass user. */
async function signIn(page: Page, as?: { user: string; password: string }) {
  await page.context().clearCookies();
  await page.goto("/ui2/login");
  if (as) {
    await page.selectOption("#method", "userpass");
    await page.fill("#username", as.user);
    await page.fill("#password", as.password);
  } else {
    await page.fill("#token", TOKEN);
  }
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
}

// Smoke test of the Phase 2 happy path against a live stack:
// login -> overview status -> secret engines -> KV folder browser.
test("login and browse the KV engine", async ({ page }) => {
  // redirected to /ui2/login
  await page.goto("/");
  await expect(page.getByText("Sign in to OpenBao")).toBeVisible();
  await expect(page).toHaveURL(/\/ui2\/login/);

  // token login -> overview
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByText("Unsealed")).toBeVisible();

  // navigate to the secret engine list and into the KV mount. The environment
  // column header is the route to a mount root now that projects lead the page.
  // Matched by href, not by name: the header shows the environment's friendly
  // label when one is set, which differs per instance.
  await page.getByRole("link", { name: "Secrets" }).click();
  await page.locator('a[href="/ui2/secrets/secret"]').first().click();
  await expect(page).toHaveURL(/\/ui2\/secrets\/secret$/);

  // the KV browser renders (breadcrumb shows the mount)
  await expect(page.getByRole("link", { name: "secret", exact: true })).toBeVisible();

  // comparison matrix page is reachable and renders
  await page.goto("/ui2/secrets/compare");
  await expect(page.getByRole("heading", { name: "Compare environments" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Compare" })).toBeVisible();
});

test("kv lifecycle: create, view, delete a secret", async ({ page }) => {
  const name = `e2e/secret-${Date.now()}`;
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.goto("/ui2/secrets/secret");
  await page.getByRole("button", { name: "New secret" }).click();
  await page.fill("#secret-name", name);
  await page.getByPlaceholder("key").first().fill("api_key");
  await page.getByPlaceholder("value").first().fill("s3cr3t-value");
  await page.getByRole("button", { name: "Create secret" }).click();

  // the new secret is selected and its key is shown
  await expect(page.getByText("version 1")).toBeVisible();
  await expect(page.getByText("api_key")).toBeVisible();

  // delete it via the danger-zone disclosure + typed confirm
  await page.getByRole("button", { name: /Advanced & danger zone/ }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.locator("#confirm-input").fill("delete");
  await page.getByRole("button", { name: "Delete everything" }).click();

  // detail panel clears and the list expands back to full width
  await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(0);
  await expect(page.getByText("version 1")).toHaveCount(0);
});

test("kv: deep-link straight to a secret resolves (no 404)", async ({ page }) => {
  const name = `deeplink/probe-${Date.now()}`;
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  // create a nested secret
  await page.goto("/ui2/secrets/secret");
  await page.getByRole("button", { name: "New secret" }).click();
  await page.fill("#secret-name", name);
  await page.getByPlaceholder("key").first().fill("api_key");
  await page.getByPlaceholder("value").first().fill("v");
  await page.getByRole("button", { name: "Create secret" }).click();
  await expect(page.getByText("version 1")).toBeVisible();

  // navigate directly to the secret's own URL: the browser lists its parent
  // folder and auto-selects the leaf instead of 404-ing on it
  await page.goto(`/ui2/secrets/secret/${name}`);
  await expect(page.getByText("Request failed (404)")).toHaveCount(0);
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  await expect(page.getByText("version 1")).toBeVisible();
});

test("kv: a folder lists each secret's fields, and a value can be edited in place", async ({ page }) => {
  const folder = `table-${Date.now()}`;
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.goto("/ui2/secrets/secret");
  await page.getByRole("button", { name: "New secret" }).click();
  await page.fill("#secret-name", `${folder}/app`);
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("key").first().fill("API_TOKEN");
  await dialog.getByPlaceholder("value").first().fill("s3cr3t-value");
  await dialog.getByRole("button", { name: "Add field" }).click();
  await dialog.getByPlaceholder("key").nth(1).fill("REGION");
  await dialog.getByPlaceholder("value").nth(1).fill("eu-central-1");
  await page.getByRole("button", { name: "Create secret" }).click();
  await expect(page.getByText("version 1")).toBeVisible();

  // the folder shows the field without opening the secret; the value stays masked
  await page.goto(`/ui2/secrets/secret/${folder}`);
  const field = page.getByRole("rowheader", { name: "API_TOKEN" });
  await expect(field).toBeVisible();
  await expect(page.getByText("s3cr3t-value")).toHaveCount(0);
  await page.getByRole("button", { name: "Show API_TOKEN" }).click();
  await expect(page.getByText("s3cr3t-value")).toBeVisible();

  // the filter finds a secret by one of its fields
  const filter = page.getByPlaceholder("Filter secrets and fields…");
  await filter.fill("api_tok");
  await expect(field).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "REGION" })).toHaveCount(0);
  await filter.fill("no-such-field");
  await expect(field).toHaveCount(0);

  // opening a secret found by a field keeps it in the list beside its panel
  await filter.fill("api_tok");
  await page.getByRole("button", { name: /^app/ }).click();
  await expect(page.getByText("version 1")).toBeVisible();
  await expect(page.getByRole("button", { name: /^app/ })).toBeVisible();
  await page.goBack();

  // Escape leaves the value alone
  await page.getByRole("button", { name: "Edit API_TOKEN" }).click();
  await page.getByRole("textbox", { name: "API_TOKEN" }).fill("typed-then-cancelled");
  await page.keyboard.press("Escape");
  await expect(page.getByText(/unsaved change/)).toHaveCount(0);

  // an edit is staged in its cell and written only by Save, as a new version
  await page.getByRole("button", { name: "Edit API_TOKEN" }).click();
  await page.getByRole("textbox", { name: "API_TOKEN" }).fill("rotated-value");
  await page.keyboard.press("Enter");
  await expect(page.getByText("1 unsaved change")).toBeVisible();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved 1 secret")).toBeVisible();

  // the secret is at version 2 with the edit, and the field nobody touched intact
  await page.getByRole("button", { name: /^app/ }).click();
  await expect(page.getByText("version 2")).toBeVisible();
  await page.getByRole("button", { name: "Show API_TOKEN" }).click();
  await page.getByRole("button", { name: "Show REGION" }).click();
  await expect(page.getByText("rotated-value")).toBeVisible();
  await expect(page.getByText("eu-central-1")).toBeVisible();

  await bao(page, "DELETE", `secret/metadata/${folder}/app`);
});

test("kv: the fields table offers only what the token may do", async ({ page }) => {
  const id = Date.now();
  const project = `acl-${id}`;
  const password = `pw-${id}`;
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await bao(page, "POST", `secret/data/${project}/config`, { data: { PORT: "8080" } });
  await bao(page, "POST", "sys/auth/userpass", { type: "userpass" }, [400]); // 400: already enabled
  // one account may read the project's values, the other only see their names
  for (const [name, data] of [["reader", '"read", "list"'], ["lister", '"list"']]) {
    await bao(page, "POST", `sys/policies/acl/${name}-${id}`, {
      policy:
        `path "secret/data/${project}/*" { capabilities = [${data}] }\n` +
        `path "secret/metadata/${project}/*" { capabilities = ["read", "list"] }`,
    });
    await bao(page, "POST", `auth/userpass/users/${name}-${id}`, {
      password,
      token_policies: `${name}-${id}`,
    });
  }
  // read-only: the value can be revealed, and nothing offers to change it
  await signIn(page, { user: `reader-${id}`, password });
  await page.goto(`/ui2/secrets/secret/${project}`);
  await page.getByRole("button", { name: "Show PORT" }).click();
  await expect(page.getByText("8080")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Edit PORT/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Add field/ })).toHaveCount(0);

  // list-only: the secret is named, its fields are not, and no read is even tried
  await signIn(page, { user: `lister-${id}`, password });
  const reads: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes(`/api/bao/secret/data/${project}/`)) reads.push(r.url());
  });
  await page.goto(`/ui2/secrets/secret/${project}`);
  await expect(page.getByRole("button", { name: /^config/ })).toBeVisible();
  await expect(page.getByText("No read access")).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "PORT" })).toHaveCount(0);
  expect(reads).toEqual([]);

  // back as root: later tests share this instance, leave it as it was found
  await signIn(page);
  await bao(page, "DELETE", `secret/metadata/${project}/config`);
  for (const name of ["reader", "lister"]) {
    await bao(page, "DELETE", `auth/userpass/users/${name}-${id}`);
    await bao(page, "DELETE", `sys/policies/acl/${name}-${id}`);
  }
});

test("kv: another environment sits beside this one, field by field", async ({ page }) => {
  const id = Date.now();
  const side = `side-${id}`;
  const project = `sbs-${id}`;
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  // a second environment; `config` differs by one field and `extra` exists only there
  await bao(page, "POST", `sys/mounts/${side}`, { type: "kv", options: { version: "2" } });
  await bao(page, "POST", `secret/data/${project}/config`, { data: { PORT: "8080", ONLY_HERE: "x" } });
  await bao(page, "POST", `${side}/data/${project}/config`, { data: { PORT: "443" } });
  await bao(page, "POST", `${side}/data/${project}/extra`, { data: { Z: "9" } });

  await page.goto(`/ui2/secrets/secret/${project}?with=${side}`);
  await expect(page.getByRole("columnheader", { name: side })).toBeVisible();
  // a field the other environment lacks is a dash there, not a value
  const lacking = page.getByRole("row", { name: /ONLY_HERE/ });
  await expect(lacking).toBeVisible();
  await expect(lacking.getByRole("button", { name: /^Show ONLY_HERE in/ })).toHaveCount(1);
  // a secret only the other environment has still gets a row, and cannot be selected here
  const elsewhere = page.getByRole("row", { name: /^extra/ });
  await expect(elsewhere).toContainText("Not here");
  await expect(elsewhere.getByRole("checkbox")).toHaveCount(0);

  // the set of columns lives in the URL and follows the menu
  await page.getByRole("button", { name: "Environments shown side by side" }).click();
  await page.getByRole("menuitem", { name: side }).click();
  await expect(page).not.toHaveURL(/with=/);
  await expect(page.getByRole("columnheader", { name: side })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /^extra/ })).toHaveCount(0);

  // a phone shows one environment, so it reads nothing from the others
  await page.setViewportSize({ width: 390, height: 844 });
  const sideReads: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes(`/api/bao/${side}/data/`)) sideReads.push(r.url());
  });
  await page.goto(`/ui2/secrets/secret/${project}?with=${side}`);
  await expect(page.getByRole("rowheader", { name: "ONLY_HERE" })).toBeVisible();
  expect(sideReads).toEqual([]);

  // later tests share this instance: leave it as it was found
  await bao(page, "DELETE", `sys/mounts/${side}`);
  await bao(page, "DELETE", `secret/metadata/${project}/config`);
});

test("kv: a folder too big to read is still a column beside a smaller one", async ({ page }) => {
  const id = Date.now();
  const side = `small-${id}`;
  const project = `big-${id}`;
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await bao(page, "POST", `sys/mounts/${side}`, { type: "kv", options: { version: "2" } });
  const names = Array.from({ length: 26 }, (_, i) => `s${String(i).padStart(2, "0")}`);
  for (const name of names) {
    await bao(page, "POST", `secret/data/${project}/${name}`, { data: { A: "1" } });
  }
  await bao(page, "POST", `${side}/data/${project}/s00`, { data: { A: "2" } });

  // alone, the big folder is the plain list of names with the reason why
  await page.goto(`/ui2/secrets/secret/${project}`);
  await expect(page.getByText(/listed for folders of up to 25 secrets/)).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "A" })).toHaveCount(0);

  // beside the small one, its column says so and the small one still shows its field
  await page.getByRole("button", { name: "Environments shown side by side" }).click();
  await page.getByRole("menuitem", { name: side }).click();
  await expect(page.getByRole("columnheader", { name: side })).toBeVisible();
  await expect(page.getByText("Too many secrets here to list values").first()).toBeVisible();
  await expect(page.getByRole("button", { name: `Show A in ${side}` })).toHaveCount(1);

  await bao(page, "DELETE", `sys/mounts/${side}`);
  for (const name of names) await bao(page, "DELETE", `secret/metadata/${project}/${name}`);
});

test("structure: cross-environment tree shows a secret and its values", async ({ page }) => {
  const folder = `struct-${Date.now()}`;
  const path = `${folder}/cfg`;
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  // seed a secret so the unified tree has something to show
  await page.goto("/ui2/secrets/secret");
  await page.getByRole("button", { name: "New secret" }).click();
  await page.fill("#secret-name", path);
  await page.getByPlaceholder("key").first().fill("api_key");
  await page.getByPlaceholder("value").first().fill("s3cr3t-value");
  await page.getByRole("button", { name: "Create secret" }).click();
  await expect(page.getByText("version 1")).toBeVisible();

  // the Structure page is reachable from Secrets and renders the env picker
  await page.goto("/ui2/secrets");
  await page.getByRole("link", { name: "Structure" }).click();
  await expect(page.getByRole("heading", { name: "Structure" })).toBeVisible();
  await expect(page.getByText("Environments", { exact: true })).toBeVisible();

  // drill into the union tree: folder -> secret -> per-environment column
  await page.getByRole("button", { name: new RegExp(folder) }).click();
  await page.getByRole("button", { name: "cfg" }).click();
  // the secret's field is shown in the (single dev) environment column
  await expect(page.getByText("api_key")).toBeVisible();

  // revealing values surfaces the seeded value
  await page.getByRole("button", { name: /Show values/ }).click();
  await expect(page.getByText("s3cr3t-value")).toBeVisible();
});

test("access section: policies, capabilities, tokens", async ({ page }) => {
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.getByRole("link", { name: "Access" }).click();

  // Policies tab lists the built-in policies and loads HCL into the editor
  await expect(page.getByRole("button", { name: "default" })).toBeVisible();
  await page.getByRole("button", { name: "default" }).click();
  await expect(page.locator("textarea")).toBeVisible();

  // Capabilities tester returns capabilities for a path
  await page.getByRole("link", { name: "Capabilities" }).click();
  await page.fill("#cap-path", "secret/data/anything");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByText("Capabilities on")).toBeVisible();

  // Tokens tab shows the active-tokens table
  await page.getByRole("link", { name: "Tokens" }).click();
  await expect(page.getByText("active token")).toBeVisible();
});

test("foundation: command palette and dark mode", async ({ page }) => {
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  // ⌘K / Ctrl+K opens the command palette and can navigate
  // The heading is server-rendered, so it can show before the shortcut
  // listener hydrates; retry the press rather than lose it.
  const input = page.getByPlaceholder("Jump to…");
  await expect(async () => {
    if (!(await input.isVisible())) await page.keyboard.press("Control+k");
    await expect(input).toBeVisible({ timeout: 1000 });
  }).toPass();
  await input.fill("secrets");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/ui2\/secrets/);

  // dark mode toggles the root .dark class
  await page.getByRole("button", { name: "Switch to dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
});

test("access management: auth methods and identity", async ({ page }) => {
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  // Auth Methods tab lists enabled methods (token is always present)
  await page.goto("/ui2/access/auth");
  await expect(page.getByRole("button", { name: /token\// })).toBeVisible();

  // Identity tab shows the Entities/Groups switcher
  await page.goto("/ui2/access/identity");
  await expect(page.getByRole("tab", { name: "Entities" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Groups" })).toBeVisible();

  // MFA tab shows TOTP methods + login enforcements
  await page.goto("/ui2/access/mfa");
  await expect(page.getByRole("heading", { name: "TOTP methods" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Login enforcements" })).toBeVisible();
});

test("operations: status, quotas, plugins", async ({ page }) => {
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.getByRole("link", { name: "Operations" }).click();
  await expect(page.getByText("Seal status")).toBeVisible();
  await expect(page.getByText("Maintenance")).toBeVisible();

  await page.getByRole("link", { name: "Plugins" }).click();
  await expect(page.getByRole("heading", { name: "auth" })).toBeVisible();

  // audit-log viewer renders (Recent activity section)
  await page.getByRole("link", { name: "Audit" }).click();
  await expect(page.getByRole("heading", { name: "Recent activity" })).toBeVisible();
});

test("guides: generate an integration snippet for an environment", async ({ page }) => {
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.getByRole("link", { name: "Guides", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Integration guides" })).toBeVisible();

  // the default (token) CLI snippet is wired to the dev `secret` KV mount
  await page.locator("#guide-env").selectOption("secret");
  await expect(page.getByText("bao kv get -mount=secret")).toBeVisible();

  // switching to AppRole regenerates the snippet with the login flow
  await page.getByRole("button", { name: "AppRole" }).click();
  await expect(page.getByText("auth/approle/login").first()).toBeVisible();
});

test("guides: a KV v1 environment gets v1 snippets", async ({ page }) => {
  const mount = `guides-v1-${Date.now()}`;
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await bao(page, "POST", `sys/mounts/${mount}`, { type: "kv", options: { version: "1" } });
  try {
    await page.goto("/ui2/guides");
    await page.locator("#guide-env").selectOption(mount);
    await page.getByRole("tab", { name: "curl" }).click();
    const curl = page.getByRole("tabpanel").locator("code");
    await expect(curl).toContainText(`/v1/${mount}/app/config`);
    await expect(curl).toContainText("jq '.data'");
    await expect(curl).not.toContainText("/data/");

    await page.getByRole("button", { name: "AppRole" }).click();
    const setup = page.locator("pre code").filter({ hasText: "bao policy write" });
    await expect(setup).toContainText(`path "${mount}/app/config"`);
    await expect(setup).not.toContainText("metadata");
  } finally {
    await bao(page, "DELETE", `sys/mounts/${mount}`);
  }
});

test("environments: customize a friendly display name", async ({ page }) => {
  const friendly = `Prod ${Date.now()}`;
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.goto("/ui2/secrets");
  // root token is an operator, so the customize control is available
  await page.getByRole("button", { name: "Customize secret/" }).click();
  await page.fill("#lbl-name", friendly);
  await page.getByRole("button", { name: "Save" }).click();

  // The friendly name replaces the raw mount path as the environment title.
  // It now names two links — the projects-matrix column header and the rail
  // card — so match the rail's, which is the one this test renamed.
  await expect(
    page.getByRole("link", { name: `${friendly} kv v2` }),
  ).toBeVisible();
});

test("settings: profile, preferences, namespaces", async ({ page }) => {
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  // preferences: theme options present
  await page.getByRole("link", { name: "Preferences" }).click();
  await expect(page.getByRole("heading", { name: "Theme" })).toBeVisible();

  // namespaces management page
  await page.getByRole("link", { name: "Namespaces" }).click();
  await expect(page.getByRole("button", { name: "New namespace" })).toBeVisible();

  // password policies tab
  await page.getByRole("link", { name: "Password Policies" }).click();
  await expect(page.getByRole("button", { name: "New policy" })).toBeVisible();
});

test("onboarding: getting-started checklist + dismiss persists", async ({ page }) => {
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  // checklist renders with derived progress (dev ships a `secret` KV mount,
  // so at least the "create an environment" step is already complete)
  await expect(page.getByText("Getting started")).toBeVisible();
  await expect(page.getByText(/of 5 complete/)).toBeVisible();

  // dismiss it, and the dismissal sticks across a reload (stored in the BFF)
  await page.getByRole("button", { name: "Dismiss getting started" }).click();
  await expect(page.getByText("Getting started")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByText("Getting started")).toHaveCount(0);
});

test("team: create a role and assign it to a member", async ({ page }) => {
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  // create a member entity via Identity
  const member = `alice-${Date.now()}`;
  await page.goto("/ui2/access/identity");
  await page.getByRole("button", { name: "New entity" }).click();
  await page.getByRole("dialog").getByRole("textbox").first().fill(member);
  await page.getByRole("button", { name: "Create", exact: true }).click();

  // Team: materialize the "viewer" role, then assign it to the member
  await page.goto("/ui2/access/team");
  const viewerCard = page.locator("li").filter({ hasText: "viewer" });
  await viewerCard.getByRole("button", { name: "Create role" }).click();
  await expect(viewerCard.getByText("Created")).toBeVisible();

  await page.getByRole("button", { name: member }).click();
  await expect(page.getByText("No roles assigned.")).toBeVisible();
  await page.getByRole("combobox", { name: "Assign a role" }).selectOption({ label: "viewer" });

  // the role badge + its remove control appear
  await expect(page.getByRole("button", { name: "Remove viewer" })).toBeVisible();
});

test("secrets: create a new environment (KV mount + label) in one step", async ({ page }) => {
  const mount = `billing${Date.now()}`;
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.goto("/ui2/secrets");
  await page.getByRole("button", { name: "New environment" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("prod", { exact: true }).fill(mount);
  await dialog.getByPlaceholder("Production").fill("Billing Prod");
  await dialog.getByRole("button", { name: "Create environment" }).click();

  // the new environment shows up with its friendly name
  await expect(page.getByText("Billing Prod").first()).toBeVisible();

  // disable it again (typed-confirm) — full lifecycle
  await page.getByLabel(`Disable ${mount}/`).click();
  const confirm = page.getByRole("dialog");
  await confirm.locator("#confirm-input").fill(mount);
  await confirm.getByRole("button", { name: "Disable environment" }).click();
  await expect(page.getByText("Billing Prod")).toHaveCount(0);
});

test("secrets: a failed label write after the mount is created retries only the label", async ({ page }) => {
  const mount = `labelfail${Date.now()}`;
  const capPath = `sys/mounts/${mount}`;
  let mountPosts = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && new URL(r.url()).pathname === `/ui2/api/bao/${capPath}`) mountPosts++;
  });

  await signIn(page);
  let labelPuts = 0;
  await page.route("**/ui2/api/labels", async (route) => {
    if (route.request().method() === "PUT" && ++labelPuts === 1) {
      await route.fulfill({ status: 500, json: { errors: ["label store unavailable"] } });
    } else {
      await route.continue();
    }
  });
  // Hold the dialog's own check (exactly this one path), so the submit runs before it answers.
  let heldChecks = 0;
  let heldRequest: Request | undefined;
  const { promise: held, resolve: release } = Promise.withResolvers<void>();
  await page.route("**/ui2/api/bao/sys/capabilities-self", async (route) => {
    const paths: string[] = route.request().postDataJSON()?.paths ?? [];
    if (paths.length === 1 && paths[0] === capPath) {
      heldChecks++;
      heldRequest = route.request();
      await held;
      await route.fulfill({ status: 200, json: { data: { [capPath]: ["deny"], capabilities: ["deny"] } } });
    } else {
      await route.continue();
    }
  });

  try {
    await page.goto("/ui2/secrets");
    await page.getByRole("button", { name: "New environment" }).click();
    const dialog = page.getByRole("dialog");
    const form = dialog.locator("form");
    await dialog.getByPlaceholder("prod", { exact: true }).fill(mount);
    await dialog.getByPlaceholder("Production").fill("Label Fail");
    await expect.poll(() => heldChecks).toBe(1);
    await dialog.getByRole("button", { name: "Create environment" }).click();

    await expect(
      dialog.getByText(
        `Environment ${mount}/ was created. We couldn't confirm its display settings were saved: label store unavailable`,
      ),
    ).toBeVisible();
    await expect(dialog.getByPlaceholder("prod", { exact: true })).toBeDisabled();
    // the check is still held, yet the form no longer waits on it
    await expect(form).toHaveAttribute("aria-busy", "false");
    const retry = form.getByRole("button", { name: "Save display settings" });
    await expect(retry).toBeVisible();
    await expect(form.getByRole("button", { name: "Close" })).toBeVisible();

    // a late denial for the created path neither shows nor blocks the retry
    release();
    // wait until the browser has the denial, so the next assertions see it
    const heldResponse = await heldRequest?.response();
    expect(heldResponse?.status()).toBe(200);
    await heldResponse?.finished();
    await expect(dialog.getByText("not allowed to create an environment")).toHaveCount(0);
    await expect(retry).toBeEnabled();
    await retry.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("listitem").filter({ hasText: `${mount}/` })).toContainText("Label Fail");
    expect(heldChecks).toBe(1);
    expect(mountPosts).toBe(1);
    expect(labelPuts).toBe(2);
  } finally {
    release();
    await page.unrouteAll({ behavior: "ignoreErrors" });
    // attempt both cleanups, so one failure does not leave the other behind
    const failures: unknown[] = [];
    await bao(page, "DELETE", capPath, undefined, [404]).catch((e: unknown) => failures.push(e));
    const labelStatus = await page.evaluate(
      async (ref) =>
        (
          await fetch("/ui2/api/labels", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ scope: "environment", ref }),
          })
        ).status,
      `${mount}/`,
    );
    if (labelStatus >= 300) failures.push(`PUT labels -> ${labelStatus}`);
    expect(failures).toEqual([]);
  }
});

test("secrets: ?new=1 deep-link auto-opens the New environment dialog", async ({ page }) => {
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.goto("/ui2/secrets?new=1");
  await expect(page.getByRole("heading", { name: "New environment" })).toBeVisible();
});

test("secrets: disabling an env warns about referencing scoped roles", async ({ page }) => {
  const env = `warnenv${Date.now()}`;
  const role = `warnrole${Date.now()}`;
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  // create an environment
  await page.goto("/ui2/secrets");
  await page.getByRole("button", { name: "New environment" }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("prod", { exact: true }).fill(env);
  await dialog.getByRole("button", { name: "Create environment" }).click();
  await expect(page.getByText(`${env}/`).first()).toBeVisible();

  // grant a scoped role over that specific environment
  await page.goto("/ui2/access/team");
  await page.getByRole("button", { name: "Grant access" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("payments-prod-viewer").fill(role);
  await dialog.getByRole("button", { name: "Specific environments" }).click();
  await dialog.locator("label").filter({ hasText: env }).locator("input").check();
  // grant on all paths in that env
  await dialog.locator("label").filter({ hasText: "Everything" }).locator("input").check();
  await dialog.getByRole("button", { name: "Grant access", exact: true }).click();
  await expect(page.getByText(role)).toBeVisible();

  // disabling the env now warns that the role still targets it
  await page.goto("/ui2/secrets");
  await page.getByLabel(`Disable ${env}/`).click();
  await expect(page.getByText(role)).toBeVisible();
  await expect(page.getByText(/scoped role/)).toBeVisible();
});

test("secrets: environment actions follow the token's mount capabilities", async ({ page }) => {
  test.setTimeout(90_000); // four sign-ins, several debounced checks and a retried query
  const id = Date.now();
  const [opsa, opsb] = [`opsa${id}`, `opsb${id}`];
  const password = `pw-${id}`;
  const dialog = page.getByRole("dialog");
  // aria-busy holds while the typed path's check is pending, so an enabled button after it is the answer
  const settled = () => expect(dialog.locator("form")).toHaveAttribute("aria-busy", "false");
  const submit = dialog.getByRole("button", { name: "Create environment" });
  const nameInput = dialog.getByPlaceholder("prod", { exact: true });
  const reason = dialog.getByText("not allowed to create an environment");
  // The caps-self response for exactly this path list (the dialog asks one path, the rail all KV mounts).
  const capsFor = (paths: string[]) =>
    page.waitForResponse((r) => {
      const q = r.request();
      if (q.method() !== "POST" || new URL(r.url()).pathname !== "/ui2/api/bao/sys/capabilities-self") return false;
      const sent: string[] = q.postDataJSON()?.paths ?? [];
      return paths.every((p) => sent.includes(p)) && (paths.length > 1 || sent.length === 1);
    });
  const capsOf = async (res: Awaited<ReturnType<typeof capsFor>>, path: string) => {
    expect(res.status(), path).toBe(200);
    return ((await res.json()).data[path] ?? []) as string[];
  };

  await signIn(page);
  let enabledUserpass = false;
  try {
    for (const m of [opsa, opsb]) await bao(page, "POST", `sys/mounts/${m}`, { type: "kv", options: { version: "2" } });
    // 400: already enabled; remove it at the end only if this test enabled it
    enabledUserpass = (await bao(page, "POST", "sys/auth/userpass", { type: "userpass" }, [400])) === 204;
    const base =
      `path "sys/mounts" { capabilities = ["read"] }\n` +
      `path "sys/internal/ui/mounts" { capabilities = ["read"] }\n` +
      `path "sys/internal/ui/mounts/*" { capabilities = ["read"] }\n` +
      `path "secret/*" { capabilities = ["read", "list"] }\n` +
      `path "${opsa}/*" { capabilities = ["read", "list"] }\n` +
      `path "${opsb}/*" { capabilities = ["read", "list"] }\n`;
    const policies = {
      envop:
        base +
        // exact beats +: opsa may only be deleted, every other single segment only enabled
        `path "sys/mounts/${opsa}" { capabilities = ["delete"] }\n` +
        `path "sys/mounts/+" { capabilities = ["update"] }\n`,
      envview: base + `path "sys/mounts/createonly${id}" { capabilities = ["create"] }\n`,
    };
    for (const [name, policy] of Object.entries(policies)) {
      await bao(page, "POST", `sys/policies/acl/${name}-${id}`, { policy });
      await bao(page, "POST", `auth/userpass/users/${name}-${id}`, { password, token_policies: `${name}-${id}` });
    }

    // envop: Disable only where it may delete; the + rule (absent from the resultant ACL) still lets it create
    await signIn(page, { user: `envop-${id}`, password });
    await page.goto("/ui2/secrets");
    await expect(page.getByLabel(`Disable ${opsa}/`)).toBeVisible();
    await expect(page.getByLabel("Customize secret/")).toBeVisible();
    await expect(page.getByLabel(`Disable ${opsb}/`)).toHaveCount(0);
    await expect(page.getByLabel("Disable secret/")).toHaveCount(0);
    await page.getByRole("button", { name: "New environment" }).click();
    let caps = capsFor([`sys/mounts/plus${id}`]);
    await nameInput.fill(`plus${id}`);
    expect(await capsOf(await caps, `sys/mounts/plus${id}`)).toContain("update");
    await settled();
    await expect(submit).toBeEnabled();
    await expect(reason).toHaveCount(0);
    await dialog.getByRole("button", { name: "Cancel" }).click();

    // envview: no Disable anywhere (asserted below, once later answers have rendered)
    await signIn(page, { user: `envview-${id}`, password });
    const railCaps = capsFor([`sys/mounts/${opsa}`, `sys/mounts/${opsb}`]);
    await page.goto("/ui2/secrets");
    expect((await railCaps).ok()).toBeTruthy();
    await page.getByRole("button", { name: "New environment" }).click();

    caps = capsFor([`sys/mounts/denied${id}`]);
    await nameInput.fill(`denied${id}`);
    await capsOf(await caps, `sys/mounts/denied${id}`);
    await expect(dialog.getByText(`This token is not allowed to create an environment named denied${id}.`)).toBeVisible();
    await expect(submit).toBeDisabled();

    // create alone does not let OpenBao enable a mount
    caps = capsFor([`sys/mounts/createonly${id}`]);
    await nameInput.fill(`createonly${id}`);
    const createOnly = await capsOf(await caps, `sys/mounts/createonly${id}`);
    expect(createOnly).toContain("create");
    expect(createOnly).not.toContain("update");
    await expect(reason).toBeVisible();
    await expect(submit).toBeDisabled();
    // the dialog rendered an answer that arrived after the rail's, so the rail has applied its own
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: /^Disable / })).toHaveCount(0);
    await page.getByRole("button", { name: "New environment" }).click();

    // a pending or failed check does not block: OpenBao answers the submit instead
    let failed = 0;
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    await page.route("**/ui2/api/bao/sys/capabilities-self", async (route) => {
      if ((route.request().postDataJSON()?.paths ?? []).includes(`sys/mounts/denied2${id}`)) {
        if (++failed === 1) await held;
        await route.fulfill({ status: 500, contentType: "application/json", body: '{"errors":["boom"]}' });
      } else {
        await route.continue();
      }
    });
    await nameInput.fill(`denied2${id}`);
    try {
      await expect.poll(() => failed).toBe(1);
      await expect(dialog.locator("form")).toHaveAttribute("aria-busy", "true");
      await expect(submit).toBeEnabled();
      await expect(reason).toHaveCount(0);
    } finally {
      release();
    }
    await page.waitForResponse((r) => r.url().includes("/sys/capabilities-self") && r.status() === 500 && failed === 2); // the app retries a failed query once
    await settled();
    await expect(submit).toBeEnabled();
    await expect(reason).toHaveCount(0);
    await submit.click();
    await expect(dialog.getByText("permission denied")).toBeVisible();
    await page.unroute("**/ui2/api/bao/sys/capabilities-self");
    expect(failed).toBe(2);
  } finally {
    await signIn(page);
    const cleanup = [`sys/mounts/${opsa}`, `sys/mounts/${opsb}`];
    for (const name of ["envop", "envview"]) cleanup.push(`auth/userpass/users/${name}-${id}`, `sys/policies/acl/${name}-${id}`);
    if (enabledUserpass) cleanup.push("sys/auth/userpass");
    // attempt every delete, so one failure does not leave credentials behind
    const failures: unknown[] = [];
    for (const path of cleanup) await bao(page, "DELETE", path).catch((e: unknown) => failures.push(e));
    expect(failures).toEqual([]);
  }
});

test("team: grant scoped access (app-specific role) with live policy preview", async ({ page }) => {
  const role = `payments-editor-${Date.now()}`;
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.goto("/ui2/access/team");
  await page.getByRole("button", { name: "Grant access" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("payments-prod-viewer").fill(role);
  // scope to specific environments (the dev `secret` mount is always present)
  await dialog.getByRole("button", { name: "Specific environments" }).click();
  for (const c of await dialog.getByRole("checkbox").all()) await c.check();
  // grant the whole environment via the path picker
  await dialog.locator("label").filter({ hasText: "Everything" }).locator("input").check();

  // the generated policy preview reflects the selection
  await expect(dialog.getByText("secret/data/*")).toBeVisible();

  await dialog.getByRole("button", { name: "Grant access", exact: true }).click();

  // the scoped role is now listed (which means policy + group were created)
  await expect(page.getByText(role)).toBeVisible();
});

test("access: issue a project credential reveals role_id/secret_id", async ({ page }) => {
  const project = `svc${Date.now()}`;
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.goto("/ui2/access/project-credentials");
  await page.getByRole("button", { name: "Issue credential" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("backend").fill(project);
  // scope to a specific environment (the dev `secret` mount is always present)
  await dialog.getByRole("button", { name: "Specific environments" }).click();
  await dialog.getByRole("checkbox").first().check();
  // grant the whole environment via the path picker
  await dialog.locator("label").filter({ hasText: "Everything" }).locator("input").check();
  await dialog.getByRole("button", { name: "Issue credential" }).click();

  // reveal step shows the one-time credentials
  await expect(page.getByText("Credentials issued")).toBeVisible();
  await expect(page.getByText("role_id").first()).toBeVisible();
  await expect(page.getByText("secret_id").first()).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  // the credential is now listed
  await expect(page.getByText(project, { exact: true })).toBeVisible();
});

test("kv: an empty environment reads as empty, not as a listing error", async ({ page }) => {
  const mount = `emptyenv${Date.now()}`;
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await bao(page, "POST", `sys/mounts/${mount}`, { type: "kv", options: { version: "2" } });
  await page.goto(`/ui2/secrets/${mount}`);
  await expect(page.getByText("This environment is empty")).toBeVisible();
  // a folder that does not exist yet opens empty too, instead of falling back to the parent
  await page.goto(`/ui2/secrets/${mount}/billing`);
  await expect(page.getByText("Nothing at this path yet")).toBeVisible();
  await expect(page.getByText(/Request failed/)).toHaveCount(0);

  // its first secret shows up in the folder right away
  await page.getByRole("button", { name: "New secret here" }).click();
  await page.fill("#secret-name", "db");
  await page.getByPlaceholder("key").first().fill("URL");
  await page.getByPlaceholder("value").first().fill("postgres://db");
  await page.getByRole("button", { name: "Create secret" }).click();
  await expect(page.getByText("version 1")).toBeVisible();
  await expect(page.getByText("Nothing at this path yet")).toHaveCount(0);
  await expect(page.getByText("db", { exact: true }).first()).toBeVisible();

  // `?folder` (the projects matrix's "Add") opens the folder even beside a same-named secret
  await bao(page, "POST", `${mount}/data/payments`, { data: { K: "v" } });
  await page.goto(`/ui2/secrets/${mount}/payments?folder`);
  await expect(page.getByText("Nothing at this path yet")).toBeVisible();
  await bao(page, "DELETE", `sys/mounts/${mount}`);
});

test("secrets: an empty secret reads as empty and can be cleared away", async ({ page }) => {
  const project = `empty-${Date.now()}`;
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  // what older project creation left behind, next to a real secret
  await bao(page, "POST", `secret/data/${project}/config`, { data: {} });
  await bao(page, "POST", `secret/data/${project}/database`, { data: { URL: "postgres://db" } });

  await page.goto(`/ui2/secrets/secret/${project}`);
  await expect(page.getByText("Empty", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add field to config" })).toHaveText("Add the first field");
  // a secret with fields gets no delete offer
  await expect(page.getByRole("button", { name: "Delete empty secret" })).toHaveCount(1);

  await page.getByRole("button", { name: "Delete empty secret" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(`secret/${project}/config`)).toBeVisible();
  await dialog.locator("#confirm-input").fill("delete");
  await dialog.getByRole("button", { name: "Delete secret" }).click();
  await expect(page.getByRole("button", { name: /^config/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^database/ })).toBeVisible();

  // the last secret of a folder is not offered: deleting it would make the folder vanish
  await bao(page, "DELETE", `secret/metadata/${project}/database`);
  await bao(page, "POST", `secret/data/${project}/config`, { data: {} });
  await page.goto(`/ui2/secrets/secret/${project}`);
  await expect(page.getByText("Empty", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete empty secret" })).toHaveCount(0);
  await bao(page, "DELETE", `secret/metadata/${project}/config`);
});

test("secrets: projects view + register a new project", async ({ page }) => {
  const project = `project${Date.now()}`;
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.goto("/ui2/secrets/projects");
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
  await page.getByRole("button", { name: "New project" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("payments", { exact: true }).fill(project);
  await dialog.getByRole("button", { name: "Create project" }).click();
  // the registered project shows up in the grid
  await expect(page.getByText(project, { exact: true })).toBeVisible();

  // Nothing is written to KV: "Add" opens the empty folder, ready for a first secret.
  await page.goto("/ui2/secrets");
  const row = page.getByRole("row").filter({ hasText: project });
  await row.getByRole("link", { name: "Add" }).first().click();
  await expect(page.getByText("Nothing at this path yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "New secret here" })).toBeVisible();
});

test("secrets: an environment the token can't list is reported, and project delete is blocked", async ({ page }) => {
  test.setTimeout(90_000); // five sign-ins and two mounts of setup
  const id = Date.now();
  const ok = `ok${id}`;
  const no = `no${id}`;
  const project = `p${id}`;
  const password = `pw-${id}`;
  const signIn = async (user?: string) => {
    await page.context().clearCookies();
    await page.goto("/ui2/login");
    if (user) {
      await page.selectOption("#method", "userpass");
      await page.fill("#username", user);
      await page.fill("#password", password);
    } else {
      await page.fill("#token", TOKEN);
    }
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  };

  await signIn();
  try {
    for (const mount of [ok, no]) {
      await bao(page, "POST", `sys/mounts/${mount}`, { type: "kv", options: { version: "2" } });
      await bao(page, "POST", `${mount}/data/${project}/db`, { data: { PASSWORD: "x" } });
    }
    await bao(page, "POST", "sys/auth/userpass", { type: "userpass" }, [400]); // 400: already enabled
    const policies = {
      nolist: `path "${ok}/*" { capabilities = ["read", "list"] }\npath "${no}/data/*" { capabilities = ["read"] }`,
      all: `path "${ok}/*" { capabilities = ["read", "list"] }\npath "${no}/*" { capabilities = ["read", "list"] }`,
    };
    for (const [name, policy] of Object.entries(policies)) {
      await bao(page, "POST", `sys/policies/acl/${name}-${id}`, { policy });
      await bao(page, "POST", `auth/userpass/users/${name}-${id}`, { password, token_policies: `${name}-${id}` });
    }
    // The notice sits behind the modal confirm dialog, so find it by id rather than by role.
    const notice = page.locator("#unlisted-envs-notice");
    const deleteBtn = page.getByRole("button", { name: `Delete ${project}`, exact: true });

    // Part 1: a token that may read `no` but not list it sees the gap, and can't delete.
    await signIn(`nolist-${id}`);
    await page.goto("/ui2/secrets");
    await expect(notice).toContainText("Couldn't list 1 of 2");
    await expect(notice).toContainText(`${no} — no list access`);
    const row = page.getByRole("row").filter({ hasText: project });
    await expect(row).toContainText("No access");
    await expect(row.getByRole("link", { name: "Add" })).toHaveCount(0);
    await expect(deleteBtn).toBeDisabled();

    await page.goto("/ui2/secrets/projects");
    await expect(notice).toContainText("Couldn't list 1 of 2");
    // Other label-only projects on the shared stack get the same badge; check this project's card.
    const card = page.getByRole("listitem").filter({ has: page.getByText(project, { exact: true }) });
    await expect(card).toContainText(`${no} — no access`);
    await expect(deleteBtn).toBeDisabled();

    // Part 2: the listing fails while the confirm dialog is open; confirm must not delete.
    await signIn(`all-${id}`);
    await page.clock.install();
    const rootList = (url: URL) =>
      url.pathname.endsWith(`/api/bao/${no}/metadata`) && url.searchParams.get("list") === "true";
    for (const path of ["/ui2/secrets", "/ui2/secrets/projects"]) {
      await page.goto(path);
      await expect(deleteBtn).toBeEnabled();
      await deleteBtn.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();

      await page.route(rootList, (route) =>
        route.fulfill({ status: 403, contentType: "application/json", body: '{"errors":["permission denied"]}' }),
      );
      const denied = page.waitForResponse((r) => rootList(new URL(r.url())));
      // Past staleTime, then a reconnect: TanStack refetches stale queries on `online`.
      await page.clock.fastForward("00:06");
      await page.context().setOffline(true);
      await page.context().setOffline(false);
      await denied;
      await expect(notice).toContainText("Couldn't list 1 of 2");

      const writes: string[] = [];
      const record = (r: { method(): string; url(): string }) => {
        const url = new URL(r.url());
        if (["DELETE", "PUT"].includes(r.method()) || url.pathname.includes(`/metadata/${project}`)) {
          writes.push(`${r.method()} ${url.pathname}`);
        }
      };
      page.on("request", record);
      await dialog.getByRole("textbox").fill(project);
      await dialog.getByRole("button", { name: "Delete project" }).click();
      await expect(dialog).toContainText("nothing was deleted");
      page.off("request", record);
      expect(writes).toEqual([]);
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
      await page.unroute(rootList);
    }
  } finally {
    await signIn();
    for (const mount of [ok, no]) await bao(page, "DELETE", `sys/mounts/${mount}`);
    for (const name of ["nolist", "all"]) {
      await bao(page, "DELETE", `auth/userpass/users/${name}-${id}`);
      await bao(page, "DELETE", `sys/policies/acl/${name}-${id}`);
    }
  }
});

test("auth: Google sign-in wizard renders", async ({ page }) => {
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.goto("/ui2/access/auth");
  await page.getByRole("button", { name: "Set up Google sign-in" }).click();
  await expect(page.getByRole("heading", { name: "Set up Google sign-in" })).toBeVisible();
  // the callback redirect URI the operator must register with Google is shown
  await expect(page.getByText("/ui2/api/auth/oidc/callback")).toBeVisible();
  await expect(page.getByText("Client ID")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Who can join" })).toBeVisible();
  await expect(page.getByText("Only these email domains")).toBeVisible();
  await expect(page.getByLabel("Add email domain")).toBeVisible();
  await expect(page.getByLabel("Default role")).toBeVisible();
  await page.getByRole("button", { name: "Different role by domain" }).click();
  await expect(page.getByRole("button", { name: "Add domain" })).toBeVisible();
  // close without submitting (no external network needed)
  await page.getByRole("button", { name: "Cancel" }).click();
});

test("coexistence: OpenBao's stock UI is still served at /ui", async ({ page }) => {
  // Our app lives at /ui2; OpenBao's own UI stays at /ui (proxied through the
  // BFF). Hitting /ui must reach the stock UI's HTML, not our app's login.
  const res = await page.goto("/ui/");
  expect(res?.status()).toBeLessThan(400);
  // The stock Ember UI boots from a <div id="ember-app"> / data-app-boot config.
  const html = await page.content();
  expect(html).toMatch(/ember|data-app-boot|OpenBao/i);
  // and it must NOT be our React app's sidebar/login
  await expect(page.getByText("Sign in to OpenBao")).toHaveCount(0);
});

// NOTE: keep this LAST — it enables an unauth auth method and sets branding,
// which changes the shared login page for any test that runs afterwards.
test("login customization: branding + method discovery", async ({ page }) => {
  await page.goto("/");
  await page.fill("#token", TOKEN);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  // enable an OIDC method and surface it on the login page (listing_visibility)
  await page.goto("/ui2/access/auth");
  await page.getByRole("button", { name: "Enable method" }).click();
  await page.getByRole("dialog").getByRole("combobox", { name: "Type", exact: true }).selectOption("oidc");
  await page.getByRole("button", { name: "Enable", exact: true }).click();
  // select the freshly enabled method from the list, then open Tune
  await page.getByRole("button", { name: /^oidc\// }).click();
  await page.getByRole("button", { name: /^Tune/ }).click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Save tune" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  // brand the login page via Settings → Login Page
  await page.goto("/ui2/settings/login");
  const title = page.getByPlaceholder("Sign in to OpenBao");
  const defaultMethod = page.getByPlaceholder("oidc");
  await title.fill("Acme Vault");
  await defaultMethod.fill("oidc");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  await page.reload();
  await expect(title).toHaveValue("Acme Vault");
  await expect(defaultMethod).toHaveValue("oidc");

  await defaultMethod.clear();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  await page.reload();
  await expect(title).toHaveValue("Acme Vault");
  await expect(defaultMethod).toHaveValue("");

  // the login page reflects branding + discovered method, token tucked away
  await page.goto("/ui2/login");
  await expect(page.getByText("Acme Vault")).toBeVisible();
  await expect(page.getByRole("button", { name: /Continue with oidc/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Other ways to sign in" })).toBeVisible();
});

