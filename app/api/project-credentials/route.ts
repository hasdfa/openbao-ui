import { NextRequest, NextResponse } from "next/server";

import { describeIssue, projectCredentials } from "@/lib/config-store";
import { isCrossSiteRequest } from "@/lib/csrf";
import { authorizeMetadata } from "@/lib/metadata-auth";
import { metadataResponse } from "@/lib/metadata-response";
import { readJsonObject } from "@/lib/request-body";
import { managedOnly } from "@/lib/transport";
import { requireOperator } from "@/lib/ui-admin";

/**
 * Definitions of issued project credentials (AppRole machine identities), per
 * namespace. Stores ONLY the non-secret definition — project, env selector, level,
 * and the materialized role/policy names — so they can be listed, rotated, and
 * revoked. The secret_id is shown once at issue/rotate time and is NEVER stored.
 *   GET /ui2/api/project-credentials  — authenticated
 *   PUT /ui2/api/project-credentials  — operator only (namespace from header)
 */
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const unavailable = managedOnly();
  if (unavailable) return unavailable;
  const auth = await authorizeMetadata(req);
  if (auth.error) return auth.error;
  const { namespace: ns } = auth;
  return metadataResponse(async () => ({ creds: (await projectCredentials.get(ns)) ?? [] }));
}

export async function PUT(req: NextRequest) {
  const unavailable = managedOnly();
  if (unavailable) return unavailable;
  const auth = await authorizeMetadata(req);
  if (auth.error) return auth.error;
  const { namespace: ns } = auth;
  if (isCrossSiteRequest(req)) {
    return NextResponse.json({ errors: ["cross-site request blocked"] }, { status: 403 });
  }
  const denied = await requireOperator(auth.token, ns);
  if (denied) return denied;
  const body = await readJsonObject(req, 2 * 1024 * 1024);
  if (body instanceof Response) return body;
  const parsed = projectCredentials.schema.safeParse(body.creds);
  if (!parsed.success) {
    return NextResponse.json({ errors: [`invalid creds: ${describeIssue(parsed.error)}`] }, { status: 400 });
  }
  return metadataResponse(async () => {
    await projectCredentials.set(ns, parsed.data);
    return { creds: parsed.data };
  });
}
