import { expect, test } from "@playwright/test";

const hardened = process.env.E2E_TRANSPORT === "hardened";
const token = process.env.E2E_TOKEN ?? "root";

test("login discovers the selected namespace's OIDC mount and starts sign-in there", async ({ page }) => {
  const namespace = `oidc-${Date.now()}`;
  const path = `/ui2/api/bao/sys/namespaces/${namespace}`;
  const write = (url: string, method: "POST" | "DELETE", data?: object, ns = "") => page.evaluate(async ({ url, method, data, ns }) => {
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json", "x-vault-namespace": ns },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  }, { url, method, data, ns });
  const login = () => write("/ui2/api/auth/login", "POST", { method: "token", token });
  await page.goto("/ui2/login");
  await login();
  await write(path, "POST", {});
  try {
    await write("/ui2/api/bao/sys/auth/staff", "POST", {
      type: "oidc", description: "Team sign-in", config: { listing_visibility: "unauth" },
    }, namespace);
    await write("/ui2/api/auth/logout", "POST");
    await page.reload();
    const signIn = page.getByRole("button", { name: "Team sign-in" });
    await expect(signIn).toHaveCount(0);
    await page.getByRole("button", { name: "Choose a namespace…" }).click();
    await page.getByLabel("Namespace", { exact: true }).fill(namespace);
    await expect(signIn).toBeVisible();
    const started = page.waitForRequest(req => req.url().endsWith("/auth/oidc/start"));
    await signIn.click();
    expect((await started).postDataJSON()).toMatchObject({ mount: "staff", namespace });
  } finally {
    await login();
    await write(path, "DELETE");
  }
});

test("deployment routes, login hydration and integration address", async ({ page, request, baseURL }) => {
  const apiStatus = await request.get("/v1/sys/seal-status");
  expect(apiStatus.status()).toBe(hardened ? 404 : 200);
  expect((await request.get("/ui/")).status()).toBe(hardened ? 404 : 200);
  if (hardened) {
    expect((await request.get("/ui")).status()).toBe(404);
    for (const path of ["init", "unseal"]) {
      expect((await request.put(`/v1/sys/${path}`, { data: {} })).status()).toBe(404);
    }
  }
  expect((await request.get("/ui2/api/auth/methods")).ok()).toBeTruthy();
  expect((await request.get("/ui2/api/bao/sys/seal-status")).status()).toBe(401);

  const violations: string[] = [];
  page.on("console", msg => { if (/content security policy/i.test(msg.text())) violations.push(msg.text()); });
  const doc = await page.goto("/ui2/login");
  const nonce = doc?.headers()["content-security-policy"]?.match(/script-src 'nonce-([^']+)'/)?.[1];
  expect(nonce).toBeTruthy();
  const scripts = await page.locator("script:not([src])").evaluateAll(nodes =>
    nodes.filter(n => n.textContent).map(n => (n as HTMLScriptElement).nonce));
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.every(scriptNonce => scriptNonce === nonce)).toBe(true);
  expect((await request.get("/ui2/openbao-horizontal-color.svg")).status()).toBe(200);
  const nextCsp = (await request.get("/ui2/login")).headers()["content-security-policy"];
  expect(nextCsp).not.toContain(`'nonce-${nonce}'`);

  await page.context().addCookies([{ name: "bao_token", value: token, url: new URL(page.url()).origin }]);
  expect((await page.request.get("/ui2/api/auth/session")).status()).toBe(401);
  await page.fill("#token", token);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  const cookies = await page.context().cookies();
  expect(cookies.find(c => c.name === "__Host-bao_token")).toMatchObject({
    secure: true, httpOnly: true, sameSite: "Lax", path: "/",
  });
  expect(cookies.some(c => c.name === "bao_token")).toBe(false);
  expect(await page.getByRole("link", { name: "Classic UI" }).count()).toBe(hardened ? 0 : 1);
  await page.getByRole("link", { name: "Guides", exact: true }).click();
  const address = hardened ? "https://api.fixture.invalid" : new URL(baseURL!).origin;
  await expect(page.locator("pre:visible")).toContainText(`export BAO_ADDR="${address}"`);
  expect(violations).toEqual([]);
});

test("renew and logout preserve a pasted renewable token", async ({ page }) => {
  await page.goto("/ui2/login");
  await page.fill("#token", token);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  const statuses = await page.evaluate(async () => {
    const auth = "/ui2/api/auth";
    const post = (url: string, data?: object) => fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: data && JSON.stringify(data),
    });
    const create = await post("/ui2/api/bao/auth/token/create", { ttl: "2m", policies: ["default"] });
    if (!create.ok) return [create.status];
    const { auth: { client_token } } = await create.json();
    const login = () => post(auth + "/login", { method: "token", token: client_token });
    const results = [];
    for (const call of [login, () => fetch(auth + "/session"), () => post(auth + "/renew"),
      () => post(auth + "/logout"), () => fetch(auth + "/session"), login]) {
      results.push((await call()).status);
    }
    await post("/ui2/api/bao/auth/token/revoke-self");
    return results;
  });
  expect(statuses).toEqual([200, 200, 200, 200, 401, 200]);
});

test("namespaced sign-in opens the user's workspace and preserves its minted child on logout", async ({ page }) => {
  await page.goto("/ui2/login");
  const namespace = `test-${Date.now()}`;
  const result = await page.evaluate(async ({ namespace, token }) => {
    const post = (path: string, data: object, ns = "") => fetch("/ui2/api/" + path, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vault-namespace": ns },
      body: JSON.stringify(data),
    });
    const check = (res: Response) => { if (!res.ok) throw new Error(`${new URL(res.url).pathname}: ${res.status}`); };
    const rootLogin = () => post("auth/login", { method: "token", token });
    check(await rootLogin());
    check(await post("bao/sys/namespaces/" + namespace, {}));
    try {
      check(await post("bao/sys/auth/staff", { type: "userpass" }, namespace));
      check(await post("bao/sys/policies/acl/issuer", {
        policy: 'path "auth/token/create" { capabilities = ["update"] }',
      }, namespace));
      check(await post("bao/auth/staff/users/example", { password: "fixture-password", token_policies: "issuer" }, namespace));
      check(await post("auth/login", { method: "userpass", namespace, mount: "staff", username: "example", password: "fixture-password" }));
      const workspace = document.cookie.split("; ").find(c => c.startsWith("bao_ns="));
      check(await fetch("/ui2/api/auth/session"));
      check(await post("auth/renew", {}));
      const lookup = await fetch("/ui2/api/bao/auth/token/lookup-self", { headers: { "x-vault-namespace": namespace } });
      check(lookup);
      const { data: { accessor } } = await lookup.json();
      const issued = await post("bao/auth/token/create", { policies: ["default"], ttl: "2m" }, namespace);
      check(issued);
      const child: string = (await issued.json()).auth.client_token;
      check(await post("auth/logout", {}));
      const loggedOut = (await fetch("/ui2/api/auth/session")).status;
      check(await post("auth/login", { method: "token", token: child, namespace }));
      check(await post("bao/auth/token/revoke-self", {}, namespace));
      check(await rootLogin());
      return { workspace, loggedOut, lookupAfterLogout: (await post("bao/auth/token/lookup-accessor", { accessor }, namespace)).status };
    } finally {
      check(await rootLogin());
      check(await fetch("/ui2/api/bao/sys/namespaces/" + namespace, { method: "DELETE" }));
    }
  }, { namespace, token });
  expect(result.workspace).toBe("bao_ns=" + namespace);
  expect(result.loggedOut).toBe(401);
  expect(result.lookupAfterLogout).toBe(200);
});
