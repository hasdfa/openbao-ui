import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

import { API_BASE } from "@/lib/base-path";
import { isCrossSiteRequest } from "@/lib/csrf";
import { getConfig } from "@/lib/ui-store";
import { loginNamespace } from "@/lib/login-namespace";
import {
  resolveOidcStartRole,
  safeAuthMount,
  withGoogleHostedDomain,
  type OidcDomainRoles,
} from "@/lib/oidc-domains";
import { openbao, OpenBaoRequestError } from "@/lib/openbao";
import { AttemptLimiter } from "@/lib/rate-limit";
import { readJsonObject } from "@/lib/request-body";
import { cookieOptions, OIDC_COOKIE_PREFIX, oidcCookieName } from "@/lib/session-cookies";
import { oidcOrigin } from "@/lib/request-origin";

const oidcLimiter = new AttemptLimiter(20);

/**
 * POST /ui2/api/auth/oidc/start  { mount?, role?, email?, namespace? }
 * Bind the nonce, mount and namespace to this authorization request's state.
 *
 * NOTE: requires an OIDC auth method configured in OpenBao with this app's
 * callback registered as an allowed redirect URI.
 */
export async function POST(req: NextRequest) {
  if (isCrossSiteRequest(req)) {
    return NextResponse.json({ error: "cross-site request blocked" }, { status: 403 });
  }
  const body = await readJsonObject(req, 4096);
  if (body instanceof Response) return body;
  const namespace = loginNamespace(body.namespace);
  if (namespace === null) return NextResponse.json({ error: "Invalid namespace path" }, { status: 400 });
  const { mount: rawMount, email, role: rawRole } = body;
  if ((rawMount !== undefined && typeof rawMount !== "string") ||
      (email !== undefined && typeof email !== "string") ||
      (rawRole !== undefined && typeof rawRole !== "string")) {
    return NextResponse.json({ error: "Invalid sign-in parameters" }, { status: 400 });
  }
  const mount = safeAuthMount(rawMount || "oidc");
  if (!mount) {
    return NextResponse.json({ error: "Invalid auth mount" }, { status: 400 });
  }
  let spec: OidcDomainRoles | undefined;
  try {
    spec = (await getConfig<{ oidcDomainRoles?: OidcDomainRoles }>("ui"))?.oidcDomainRoles;
  } catch {
    return NextResponse.json({ error: "UI sign-in settings unavailable" }, { status: 503 });
  }
  const resolved = resolveOidcStartRole({
    spec,
    mount,
    namespace,
    email,
    role: rawRole,
  });
  if ("error" in resolved) {
    return NextResponse.json(resolved, { status: 400 });
  }
  const role = resolved.role;
  const hd = resolved.hd;
  const nonce = crypto.randomUUID();
  const identity = email?.trim().toLowerCase();
  if (identity && !oidcLimiter.reserve([namespace, mount, identity])) {
    return NextResponse.json({ error: "Too many sign-in attempts. Try again in a minute." }, { status: 429 });
  }
  const store = await cookies();
  if (store.getAll().filter(c => c.name.startsWith(OIDC_COOKIE_PREFIX)).length >= 8) {
    return NextResponse.json({ error: "Finish a pending sign-in, or try again in five minutes." }, { status: 429 });
  }
  let redirectUri: string;
  try {
    redirectUri = `${oidcOrigin(req)}${API_BASE}/auth/oidc/callback`;
  } catch {
    return NextResponse.json({ error: "Configure OPENBAO_UI_PUBLIC_URL for OIDC sign-in." }, { status: 503 });
  }
  try {
    const res = await openbao.oidcAuthURL(mount, role, redirectUri, nonce, namespace);
    // OpenBao returns 200 with an empty auth_url (no error) when the role's
    // allowed_redirect_uris doesn't include this exact URI, or role_type isn't
    // "oidc". Surface that as an actionable error instead of a silent dead-end.
    if (!res.data.auth_url) {
      return NextResponse.json(
        {
          error: `OpenBao returned no authorization URL. Add "${redirectUri}" to the "${role || "default"}" role's allowed_redirect_uris and ensure role_type is "oidc".`,
        },
        { status: 400 },
      );
    }
    const state = new URL(res.data.auth_url).searchParams.get("state");
    if (!state) return NextResponse.json({ error: "OpenBao returned an incomplete sign-in URL." }, { status: 502 });
    store.set(oidcCookieName(state), [nonce, mount, namespace].join("|"), { ...cookieOptions, maxAge: 300 });
    const authUrl = hd
      ? withGoogleHostedDomain(res.data.auth_url, hd)
      : res.data.auth_url;
    return NextResponse.json({ authUrl });
  } catch (err) {
    if (err instanceof OpenBaoRequestError && [400, 403, 404].includes(err.status)) {
      return NextResponse.json({ error: "OpenBao rejected the OIDC request" }, { status: 400 });
    }
    return NextResponse.json({ error: "Could not start OIDC login" }, { status: 502 });
  }
}
