import { expect, test, type Page } from "@playwright/test";

const TOKEN = process.env.E2E_TOKEN ?? "root";
const HCL = `path "sys/policies/acl" { capabilities = ["list"] }
path "sys/internal/ui/resultant-acl" { capabilities = ["read"] }`;

/** Calls the app's proxy from the page, which alone sends the Secure session cookie. */
async function api(page: Page, method: "GET" | "POST" | "DELETE", path: string, body?: object, ns = "") {
  return page.evaluate(async ({ method, path, body, ns }) => {
    const res = await fetch(`/ui2/api/${path}`, {
      method,
      headers: { "content-type": "application/json", ...(ns ? { "x-vault-namespace": ns } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  }, { method, path, body, ns });
}

async function ok(page: Page, method: "POST" | "DELETE", path: string, body?: object, ns = "") {
  const res = await api(page, method, path, body, ns);
  if (res.status >= 300) throw new Error(`${method} ${path} returned ${res.status}`);
  return res.json;
}

const rootLogin = (page: Page) => ok(page, "POST", "auth/login", { method: "token", token: TOKEN });

// Filled in as each object is created, so cleanup removes only what exists.
let created: { ns?: string; policy?: string; token?: string } = {};

test.afterEach(async ({ page }) => {
  const { ns, policy, token } = created;
  created = {};
  if (!ns && !policy && !token) return;
  const errors: string[] = [];
  const attempt = async (fn: () => Promise<unknown>) => {
    try { await fn(); } catch (e) { errors.push(String(e)); }
  };
  await page.goto("/ui2/login");
  await rootLogin(page);
  if (token) await attempt(() => ok(page, "POST", "bao/auth/token/revoke", { token }));
  if (policy) await attempt(async () => {
    const res = await api(page, "DELETE", `bao/sys/policies/acl/${policy}`);
    if (res.status >= 300 && res.status !== 404) throw new Error(`DELETE policy ${policy} returned ${res.status}`);
  });
  if (ns) await attempt(async () => {
    const res = await api(page, "DELETE", `bao/sys/namespaces/${ns}`);
    if (res.status === 404) return;
    if (res.status >= 300) throw new Error(`DELETE namespace ${ns} returned ${res.status}`);
    // Namespace deletion is asynchronous on the pinned OpenBao.
    await expect.poll(async () => (await api(page, "GET", `bao/sys/namespaces/${ns}`)).status, { timeout: 15_000 }).toBe(404);
  });
  if (errors.length) throw new Error(`cleanup failed: ${errors.join("; ")}`);
});

test("capability-gated navigation follows child-namespace grants", async ({ page }) => {
  test.setTimeout(60_000); // two full UI sign-ins; ~30s against a cold `next dev`
  const ts = Date.now();
  const ns = `acl-nav-${ts}`;
  const rootPolicy = `aclnav-${ts}`;

  await page.goto("/ui2/login");
  await rootLogin(page);
  // Recorded before each write: a lost response must not hide a created object from cleanup.
  created.ns = ns;
  await ok(page, "POST", `bao/sys/namespaces/${ns}`, {});
  await ok(page, "POST", "bao/sys/policies/acl/aclnav", { policy: HCL }, ns);
  const child: string = (await ok(page, "POST", "bao/auth/token/create", { policies: ["aclnav"], ttl: "10m" }, ns)).auth.client_token;
  created.policy = rootPolicy;
  await ok(page, "POST", `bao/sys/policies/acl/${rootPolicy}`, { policy: HCL });
  const control: string = (await ok(page, "POST", "bao/auth/token/create", { policies: [rootPolicy], ttl: "10m" })).auth.client_token;
  created.token = control;

  for (const { token, namespace } of [{ token: control, namespace: "" }, { token: child, namespace: ns }]) {
    await ok(page, "POST", "auth/logout");
    const forNs = (ns: string, path: string) => page.waitForResponse(async (res) =>
      res.url().includes(path) && ((await res.request().headerValue("x-vault-namespace")) ?? "") === ns);
    // The login form is usable only once hydrated and its methods loaded: an unauth
    // OIDC method folds the token form under "Other ways to sign in".
    let methods = forNs("", "/api/auth/methods");
    await page.goto("/ui2/login");
    let listed = await methods;
    if (namespace) {
      methods = forNs(namespace, "/api/auth/methods");
      await page.getByRole("button", { name: "Choose a namespace…" }).click();
      await page.getByLabel("Namespace", { exact: true }).fill(namespace);
      listed = await methods;
    }
    const found: { type: string }[] = (await listed.json()).methods ?? [];
    if (found.some((m) => m.type === "oidc")) {
      await page.getByRole("button", { name: "Other ways to sign in" }).click();
    }
    await page.fill("#token", token);
    const acl = forNs(namespace, "/sys/internal/ui/resultant-acl");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    expect((await acl).status()).toBe(200);

    // The gate is optimistic while the ACL loads: Operations (sys/audit, not granted)
    // disappearing proves the real ACL is applied before the Access link is checked.
    const sidebar = page.locator("aside");
    await expect(sidebar.getByRole("link", { name: "Overview" })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Operations" })).toHaveCount(0);
    const access = sidebar.getByRole("link", { name: "Access", exact: true });
    await expect(access).toHaveAttribute("href", /\/ui2\/access$/);

    await access.click();
    await expect(page.getByRole("heading", { name: "Access" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Auth Methods", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Policies", exact: true })).toBeVisible();
  }
});
