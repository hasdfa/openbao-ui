import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

import { BASE_PATH } from "@/lib/base-path";
import { loginNamespace, withLoginNamespace } from "@/lib/login-namespace";
import { openbao } from "@/lib/openbao";
import { safeAuthMount } from "@/lib/oidc-domains";
import { cookieOptions, oidcCookieName } from "@/lib/session-cookies";
import { setToken } from "@/lib/session";

function redirect(location: string) {
  return new NextResponse(null, { status: 303, headers: { location, "cache-control": "no-store" } });
}

/**
 * GET /ui2/api/auth/oidc/callback?code=&state=
 * The OIDC provider redirects here; we exchange the code for a token, store it,
 * and bounce to the app.
 */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";

  const store = await cookies();
  const name = oidcCookieName(state);
  const transaction = store.get(name)?.value;
  if (transaction) store.set(name, "", { ...cookieOptions, maxAge: 0 });
  const [nonce, rawMount, rawNamespace] = transaction?.split("|") ?? [];
  const mount = rawMount && safeAuthMount(rawMount);
  const namespace = rawNamespace === undefined ? null : loginNamespace(rawNamespace);
  if (!code || !state || !nonce || !mount || namespace === null) {
    return redirect(`${BASE_PATH}/login?error=Invalid+OIDC+callback`);
  }
  try {
    const res = await openbao.oidcCallback(mount, state, code, nonce, namespace);
    await setToken(res.auth.client_token, res.auth.lease_duration);
    return withLoginNamespace(redirect(BASE_PATH), namespace);
  } catch {
    return redirect(`${BASE_PATH}/login?error=OIDC+login+failed`);
  }
}
