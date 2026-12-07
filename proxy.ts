import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

import { BASE_PATH } from "@/lib/base-path";
import { requestOrigin } from "@/lib/request-origin";
import { COOKIE_NAME, LEGACY_ISSUED_COOKIE } from "@/lib/session-cookies";
import { hardenedTransport } from "@/lib/transport";

// Leave matcher unset. Next prefixes explicit matchers with /ui2, but the
// runtime decision about forwarding /ui and /v1 must also cover the site root.
export function proxy(req: NextRequest) {
  const url = new URL(req.url);
  const path = url.pathname;
  if (/^\/(ui|v1)(\/|$)/.test(path)) {
    if (hardenedTransport()) return new NextResponse(null, { status: 404 });
    const target = new URL(process.env.OPENBAO_ADDR ?? "http://127.0.0.1:8200");
    target.pathname = path === "/ui" ? "/ui/" : path;
    target.search = url.search;
    return NextResponse.rewrite(target);
  }

  if (path !== BASE_PATH && !path.startsWith(BASE_PATH + "/")) return NextResponse.next();
  const rel = path.slice(BASE_PATH.length);
  if (rel.startsWith("/api/") || rel.startsWith("/_next/") ||
      /^\/openbao-(horizontal|vertical)-(color|white)\.svg$/.test(rel)) return NextResponse.next();

  if (rel !== "/login" && rel !== "/login/" &&
      !req.cookies.has(COOKIE_NAME) && !req.cookies.has(LEGACY_ISSUED_COOKIE)) {
    const next = new URLSearchParams({ next: path + url.search });
    return NextResponse.redirect(new URL(`${BASE_PATH}/login?${next}`, requestOrigin(req)));
  }

  const nonce = randomBytes(16).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'", `script-src 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'", "img-src 'self' https: data:", "font-src 'self'",
    `connect-src 'self'${dev ? " ws: wss:" : ""}`, "object-src 'none'", "base-uri 'none'",
    "form-action 'self'", "frame-ancestors 'none'",
  ].join("; ");
  const headers = new Headers(req.headers);
  headers.set("content-security-policy", csp);
  headers.set("x-nonce", nonce);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
