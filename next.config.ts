import type { NextConfig } from "next";

import { BASE_PATH } from "./lib/base-path";
import { version } from "./package.json";

const nextConfig: NextConfig = {
  output: "standalone",
  // Shown on the About page.
  env: { NEXT_PUBLIC_UI_VERSION: version },
  // pg is external by default; mysql2 is not.
  serverExternalPackages: ["mysql2"],
  basePath: BASE_PATH,
  // OpenBao's stock UI canonicalizes to a trailing slash (`/ui` -> 307 -> `/ui/`).
  // Next's default trailing-slash redirect does the opposite (`/ui/` -> 308 ->
  // `/ui`), which would bounce forever against the proxied stock UI. Skip Next's
  // redirect so `/ui/` is proxied straight through and resolves (200).
  skipTrailingSlashRedirect: true,
  async redirects() {
    return [
      {
        source: "/",
        destination: BASE_PATH,
        basePath: false,
        permanent: false,
      },
      {
        // skipTrailingSlashRedirect (above) also skips `/ui2/` -> `/ui2`, and
        // Next answers the slashed app root with an empty 200. Deeper paths
        // still route with a trailing slash, so only the root needs this.
        source: `${BASE_PATH}/`,
        destination: BASE_PATH,
        basePath: false,
        permanent: false,
      },
    ];
  },
  async headers() {
    // Security headers for a secrets UI: no framing (clickjacking), no MIME
    // sniffing, and no referrer leakage of paths to third parties.
    return [
      {
        source: "/:path*",
        basePath: false,
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default nextConfig;
