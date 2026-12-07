import { NextRequest, NextResponse } from "next/server";

import { isCrossSiteRequest } from "@/lib/csrf";
import { openbao, OPENBAO_ADDR, OpenBaoRequestError } from "@/lib/openbao";
import { BodyTooLargeError, readBoundedBody } from "@/lib/request-body";
import { getToken } from "@/lib/session";

/**
 * Authenticated passthrough proxy: /ui2/api/bao/<path> -> OPENBAO_ADDR/v1/<path>
 *
 * Injects the httpOnly token (so it never reaches client JS) and forwards the
 * caller's namespace. Client-side TanStack Query talks only to this route.
 *
 * Notes:
 *  - OpenBao LIST is expressed as GET with `?list=true` (browsers can't send the
 *    LIST verb), which this proxy forwards verbatim.
 *  - We deliberately scope to the user's own token — this is no more privileged
 *    than the user calling the OpenBao API directly.
 */
async function handle(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> },
) {
  const token = await getToken();
  if (!token) {
    return NextResponse.json({ errors: ["not authenticated"] }, { status: 401 });
  }

  // CSRF defense-in-depth on state-changing methods.
  if (req.method !== "GET" && req.method !== "HEAD" && isCrossSiteRequest(req)) {
    return NextResponse.json({ errors: ["cross-site request blocked"] }, { status: 403 });
  }

  const { path } = await ctx.params;
  // Keep the proxy strictly scoped under /v1/ — reject traversal segments
  // (encodeURIComponent does not encode "." so ".." would otherwise escape).
  if (path.some((seg) => seg === "." || seg === "..")) {
    return NextResponse.json({ errors: ["invalid path"] }, { status: 400 });
  }
  const search = req.nextUrl.search; // preserves ?list=true, ?version=N, etc.
  const url = `${OPENBAO_ADDR}/v1/${path.map(encodeURIComponent).join("/")}${search}`;

  const headers: Record<string, string> = { "X-Vault-Token": token };
  const ns = req.headers.get("x-vault-namespace");
  if (ns) headers["X-Vault-Namespace"] = ns;

  const hasBody = !["GET", "HEAD"].includes(req.method);
  let body: Buffer<ArrayBuffer> | undefined;
  if (hasBody) {
    try {
      body = await readBoundedBody(req, 2 * 1024 * 1024);
      if (body.length) headers["Content-Type"] = "application/json";
    } catch (error) {
      if (error instanceof BodyTooLargeError) {
        return NextResponse.json({ errors: ["request body too large"] }, { status: 413 });
      }
      return NextResponse.json({ errors: ["invalid request body"] }, { status: 400 });
    }
  }

  try {
    // OpenBao also has public endpoints. A cookie must authenticate before
    // this proxy can forward anything, including bootstrap or discovery.
    await openbao.lookupSelf(token);
    const upstream = await fetch(url, {
      method: req.method,
      headers,
      body: body?.length ? body : undefined,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    const data = await readBoundedBody(upstream, 4 * 1024 * 1024);
    return new NextResponse(data.length ? data : null, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? "application/json",
        "Content-Security-Policy": "sandbox; default-src 'none'; frame-ancestors 'none'",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof OpenBaoRequestError && [400, 403, 404].includes(error.status)) {
      return NextResponse.json({ errors: ["not authenticated"] }, { status: 401 });
    }
    return NextResponse.json({ errors: ["could not read OpenBao response"] }, { status: 502 });
  }
}

export {
  handle as GET,
  handle as POST,
  handle as PUT,
  handle as PATCH,
  handle as DELETE,
};
