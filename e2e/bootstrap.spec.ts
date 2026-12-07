import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";

const image = process.env.E2E_BOOTSTRAP_IMAGE;
test.skip(!image, "Requires a candidate image for fresh storage");
test.use({ screenshot: "off", trace: "off", video: "off" });

for (const seal of ["shamir", "static"]) {
  test(`initialize a fresh ${seal} instance through the browser`, async ({ page }) => {
    test.setTimeout(90_000);
    const recovery = seal === "static";
    const container = execFileSync("docker", [
      "run", "--pull=never", "-d", "--init", "-p", "127.0.0.1::3000",
      ...(recovery ? ["-e", "BAO_SEAL_STATIC_KEY"] : []), image!,
    ], { encoding: "utf8", env: { ...process.env, BAO_SEAL_STATIC_KEY: randomBytes(32).toString("base64") } }).trim();
    try {
      const host = execFileSync("docker", ["port", container, "3000/tcp"], { encoding: "utf8" }).trim();
      const origin = `http://${host}`;
      await expect.poll(async () => {
        try { return (await fetch(origin + "/v1/sys/seal-status")).status; } catch { return 0; }
      }, { timeout: 45_000 }).toBe(200);
      await page.goto(origin + "/ui2/login");
      await page.getByLabel(recovery ? "Recovery shares" : "Key shares").fill("3");
      await page.getByLabel("Threshold").fill("2");
      const [initialized] = await Promise.all([
        page.waitForResponse(response => response.url() === origin + "/v1/sys/init"),
        page.getByRole("button", { name: "Initialize", exact: true }).click(),
      ]);
      expect(initialized.status()).toBe(200);
      const init = await initialized.json();
      await expect(page.getByText(`${recovery ? "Recovery" : "Unseal"} keys (3)`, { exact: true })).toBeVisible();
      const shares = await page.locator("li code").allTextContents();
      const expectedShares: string[] = recovery ? init.recovery_keys_base64 : init.keys_base64;
      expect(new Set(shares.filter(Boolean)).size).toBe(3);
      expect(shares.every((share, i) => share === expectedShares[i])).toBe(true);
      const token = await page.locator("code").last().innerText();
      await page.getByRole("button", { name: /I've saved them/ }).click();
      if (recovery) {
        const refresh = page.getByRole("button", { name: "Check status" });
        await expect(async () => {
          if (await refresh.isVisible()) await refresh.click();
          await expect(page.locator("#token")).toBeVisible({ timeout: 500 });
        }).toPass({ timeout: 20_000 });
      } else {
        for (const share of shares.slice(0, 2)) {
          await page.getByLabel("Unseal key", { exact: true }).fill(share);
          await page.getByRole("button", { name: "Submit key" }).click();
          if (share === shares[0]) await expect(page.getByText("Progress: 1 / 2")).toBeVisible();
        }
      }
      await page.locator("#token").fill(token);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    } finally {
      execFileSync("docker", ["rm", "-fv", container]);
    }
  });
}
