import { NextResponse } from "next/server";

import { isCrossSiteRequest } from "@/lib/csrf";
import { openbao, OpenBaoRequestError } from "@/lib/openbao";
import { getSessionToken, setToken } from "@/lib/session";

/** POST /ui2/api/auth/renew — renew-self and refresh the cookie lifetime. */
export async function POST(req: Request) {
  if (isCrossSiteRequest(req)) {
    return NextResponse.json({ error: "cross-site request blocked" }, { status: 403 });
  }
  const session = await getSessionToken();
  if (!session) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  try {
    const res = await openbao.renewSelf(session.token);
    const ttl = res.auth.lease_duration;
    await setToken(res.auth.client_token || session.token, ttl, session.issued);
    return NextResponse.json({ ttl });
  } catch (err) {
    if (err instanceof OpenBaoRequestError && err.status === 403) {
      // A policy may deny renew-self on an otherwise valid token.
      return NextResponse.json({ error: "Renewal denied" }, { status: 403 });
    }
    if (err instanceof OpenBaoRequestError && err.status === 400) {
      return NextResponse.json({ error: "Token cannot be renewed" }, { status: 400 });
    }
    return NextResponse.json({ error: "Could not renew with OpenBao" }, { status: 502 });
  }
}
