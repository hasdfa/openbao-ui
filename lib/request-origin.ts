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
  const compat = !hardenedTransport();
  const forwardedHost = compat && req.headers.get("x-forwarded-host")?.split(",", 1)[0].trim();
  const forwardedProto = compat && req.headers.get("x-forwarded-proto")?.split(",", 1)[0].trim();
  const authority = forwardedHost || req.headers.get("host") || url.host;
  const scheme = forwardedProto || url.protocol.slice(0, -1);
  if (scheme !== "https" && scheme !== "http") throw new Error("Invalid scheme");
  if (!/^(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::\d+)?$/i.test(authority)) throw new Error("Invalid Host");
  return new URL(`${scheme}://${authority}`).origin;
}

export function oidcOrigin(req: Request): string {
  if (hardenedTransport() && !configuredOrigin()) {
    throw new Error("Set OPENBAO_UI_PUBLIC_URL for OIDC sign-in in hardened mode.");
  }
  return requestOrigin(req);
}
