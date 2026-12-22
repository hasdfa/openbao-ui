import { NextRequest, NextResponse } from "next/server";

import { isCrossSiteRequest } from "@/lib/csrf";
import { getConfig, setConfig } from "@/lib/ui-store";
import { authorizeMetadata } from "@/lib/metadata-auth";
import { metadataResponse } from "@/lib/metadata-response";
import { projectCredentials } from "@/lib/metadata-validation";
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

const key = (ns: string) => `project-credentials::${ns}`;

export async function GET(req: NextRequest) {
  const unavailable = managedOnly();
  if (unavailable) return unavailable;
  const auth = await authorizeMetadata(req);
  if (auth.error) return auth.error;
  const { namespace: ns } = auth;
  return metadataResponse(async () => {
    const creds = projectCredentials((await getConfig(key(ns))) ?? []);
    if (!creds) throw new Error("Unreadable project credential list");
    return { creds };
  });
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
  const creds = projectCredentials(body.creds);
  if (!creds) {
    return NextResponse.json({ errors: ["invalid project credential definition"] }, { status: 400 });
  }
  return metadataResponse(async () => {
    await setConfig(key(ns), creds);
    return { creds };
  });
}
