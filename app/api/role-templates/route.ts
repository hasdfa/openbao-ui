import { NextRequest, NextResponse } from "next/server";

import { describeIssue, roleTemplates } from "@/lib/config-store";
import { isCrossSiteRequest } from "@/lib/csrf";
import { authorizeMetadata } from "@/lib/metadata-auth";
import { metadataResponse } from "@/lib/metadata-response";
import { readJsonObject } from "@/lib/request-body";
import { managedOnly } from "@/lib/transport";
import { DEFAULT_ROLE_TEMPLATES } from "@/lib/role-defaults";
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

export async function GET(req: NextRequest) {
  const unavailable = managedOnly();
  if (unavailable) return unavailable;
  const auth = await authorizeMetadata(req);
  if (auth.error) return auth.error;
  const { namespace: ns } = auth;
  return metadataResponse(async () => ({ templates: (await roleTemplates.get(ns)) ?? DEFAULT_ROLE_TEMPLATES }));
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
  const parsed = roleTemplates.schema.safeParse(body.templates);
  if (!parsed.success) {
    return NextResponse.json({ errors: [`invalid templates: ${describeIssue(parsed.error)}`] }, { status: 400 });
  }
  return metadataResponse(async () => {
    await roleTemplates.set(ns, parsed.data);
    return { templates: parsed.data };
  });
}
