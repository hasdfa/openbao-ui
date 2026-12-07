import { defineConfig } from "@playwright/test";

// E2E runs against an already-running stack (UI + OpenBao). The easiest way to
// get one is the single image:
//   BAO_DEV_ROOT_TOKEN_ID=local-dev-token docker compose -f docker-compose.dev.yml up --build
// then: E2E_TOKEN=local-dev-token pnpm e2e
export default defineConfig({
  testDir: "./e2e",
  // Suites share one OpenBao instance and mutate auth/branding configuration.
  workers: 1,
  reporter: "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    viewport: { width: 1366, height: 900 },
    screenshot: "only-on-failure",
  },
});
