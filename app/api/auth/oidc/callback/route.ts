import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

import { BASE_PATH } from "@/lib/base-path";
import { openbao } from "@/lib/openbao";
import { safeAuthMount } from "@/lib/oidc-domains";
import { cookieOptions, OIDC_NONCE, OIDC_MOUNT } from "@/lib/session-cookies";
import { setToken } from "@/lib/session";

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
  const nonce = store.get(OIDC_NONCE)?.value;
  const rawMount = store.get(OIDC_MOUNT)?.value;
  const mount = rawMount && safeAuthMount(rawMount);
  for (const name of [OIDC_NONCE, OIDC_MOUNT]) {
    store.set(name, "", { ...cookieOptions, maxAge: 0 });
  }
  let location: string = BASE_PATH;
  if (!code || !state || !nonce || !mount) {
    location = `${BASE_PATH}/login?error=Invalid+OIDC+callback`;
  } else {
    try {
      const res = await openbao.oidcCallback(mount, state, code, nonce);
      await setToken(res.auth.client_token, res.auth.lease_duration, true);
    } catch {
      location = `${BASE_PATH}/login?error=OIDC+login+failed`;
    }
  }
  return new NextResponse(null, { status: 303, headers: { location, "cache-control": "no-store" } });
}
