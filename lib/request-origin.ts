import { hardenedTransport } from "@/lib/transport";

/** Pin the browser-facing origin behind TLS termination or a host-rewriting proxy. */
export function configuredOrigin(): string | undefined {
  const raw = process.env.OPENBAO_UI_PUBLIC_URL?.trim();
  if (!raw) return undefined;
  const url = new URL(raw);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      (process.env.NODE_ENV === "production" && url.protocol === "http:" &&
        !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) {
    throw new Error("Invalid OPENBAO_UI_PUBLIC_URL");
  }
  return url.origin;
}

export function requestOrigin(req: Request): string {
  const origin = configuredOrigin();
  if (origin) return origin;
  const url = new URL(req.url);
  const host = req.headers.get("host") ?? url.host;
  if (!/^(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::\d+)?$/i.test(host)) throw new Error("Invalid Host");
  return new URL(`${url.protocol}//${host}`).origin;
}

export function oidcOrigin(req: Request): string {
  if (hardenedTransport() && !configuredOrigin()) {
    throw new Error("Set OPENBAO_UI_PUBLIC_URL for OIDC sign-in in hardened mode.");
  }
  return requestOrigin(req);
}
