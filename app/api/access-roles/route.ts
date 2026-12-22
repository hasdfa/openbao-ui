import { NextRequest, NextResponse } from "next/server";

import { isCrossSiteRequest } from "@/lib/csrf";
import { getConfig, setConfig } from "@/lib/ui-store";
import { authorizeMetadata } from "@/lib/metadata-auth";
import { metadataResponse } from "@/lib/metadata-response";
import { isAccessRole } from "@/lib/metadata-validation";
import { readJsonObject } from "@/lib/request-body";
import { managedOnly } from "@/lib/transport";
import { requireOperator } from "@/lib/ui-admin";

/**
 * Definitions of scoped access roles (shareable env groups + project-specific
 * groups), per namespace. These are the structured intent ({ name, env
 * selector, level, paths }); materializing one into an OpenBao policy +
 * identity group happens client-side. Stored so they're editable and
 * re-syncable. Unlike project credentials these rows carry no project field,
 * which is why the v2 migration leaves them alone.
 *   GET /ui2/api/access-roles  — authenticated
 *   PUT /ui2/api/access-roles  — operator only (namespace from header)
 */
export const dynamic = "force-dynamic";

const key = (ns: string) => `access-roles::${ns}`;

export async function GET(req: NextRequest) {
  const unavailable = managedOnly();
  if (unavailable) return unavailable;
  const auth = await authorizeMetadata(req);
  if (auth.error) return auth.error;
  const { namespace: ns } = auth;
  return metadataResponse(async () => ({ roles: (await getConfig<unknown[]>(key(ns))) ?? [] }));
}

export async function PUT(req: NextRequest) {
  const unavailable = managedOnly();
  if (unavailable) return unavailable;
  const auth = await authorizeMetadata(req);
  if (auth.error) return auth.error;
  const { namespace: ns } = auth;
  if (isCrossSiteRequest(req)) {
    return NextResponse.json(
      { errors: ["cross-site request blocked"] },
      { status: 403 },
    );
  }
  // Namespace from the caller's header gates the operator check and the key.
  const denied = await requireOperator(auth.token, ns);
  if (denied) return denied;
  const body = await readJsonObject(req, 2 * 1024 * 1024);
  if (body instanceof Response) return body;
  if (!Array.isArray(body.roles) || !body.roles.every(isAccessRole)) {
    return NextResponse.json({ errors: ["expected an array of access role definitions"] }, { status: 400 });
  }
  return metadataResponse(async () => {
    await setConfig(key(ns), body.roles);
    return { roles: body.roles };
  });
}
