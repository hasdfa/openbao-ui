import { NextResponse } from "next/server";

import { isCrossSiteRequest } from "@/lib/csrf";
import { openbao } from "@/lib/openbao";
import { clearToken, getSessionToken } from "@/lib/session";

/** POST /ui2/api/auth/logout — clears the session cookie. */
export async function POST(req: Request) {
  if (isCrossSiteRequest(req)) {
    return NextResponse.json({ error: "cross-site request blocked" }, { status: 403 });
  }
  const session = await getSessionToken();
  if (session?.issued) {
    // End the browser session even if OpenBao is unavailable.
    await openbao.revokeSelf(session.token).catch(() => {});
  }
  await clearToken();
  return NextResponse.json({ ok: true });
}
