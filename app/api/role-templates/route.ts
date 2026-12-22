import { NextRequest, NextResponse } from "next/server";

import { isCrossSiteRequest } from "@/lib/csrf";
import { getConfig, setConfig } from "@/lib/ui-store";
import { authorizeMetadata } from "@/lib/metadata-auth";
import { metadataResponse } from "@/lib/metadata-response";
import { isRoleTemplate } from "@/lib/metadata-validation";
import { readJsonObject } from "@/lib/request-body";
import { managedOnly } from "@/lib/transport";
import { DEFAULT_ROLE_TEMPLATES, type RoleTemplate } from "@/lib/role-defaults";
import { requireOperator } from "@/lib/ui-admin";

/**
 * Role-template catalog (the Team view's standard roles), per namespace. The
 * namespace is taken from the header and authorized against OpenBao before
 * accessing the local metadata store.
 *   GET /ui2/api/role-templates  — authenticated; seeded with the built-in
 *       defaults until an operator customizes them.
 *   PUT /ui2/api/role-templates  — operator only; saves the list.
 *
 * Templates are non-secret presentation/config data; materializing one into an
 * actual policy + group happens client-side via the OpenBao API.
 */
export const dynamic = "force-dynamic";

const key = (ns: string) => `role-templates::${ns}`;

export async function GET(req: NextRequest) {
  const unavailable = managedOnly();
  if (unavailable) return unavailable;
  const auth = await authorizeMetadata(req);
  if (auth.error) return auth.error;
  const { namespace: ns } = auth;
  return metadataResponse(async () => ({ templates: (await getConfig<RoleTemplate[]>(key(ns))) ?? DEFAULT_ROLE_TEMPLATES }));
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
  // Namespace comes from the caller's header and gates the operator check, so
  // templates can only be written for a namespace the caller administers.
  const denied = await requireOperator(auth.token, ns);
  if (denied) return denied;

  const body = await readJsonObject(req, 2 * 1024 * 1024);
  if (body instanceof Response) return body;
  if (!Array.isArray(body.templates) || !body.templates.every(isRoleTemplate)) {
    return NextResponse.json(
      { errors: ["expected an array of role templates"] },
      { status: 400 },
    );
  }
  return metadataResponse(async () => {
    await setConfig(key(ns), body.templates);
    return { templates: body.templates };
  });
}
