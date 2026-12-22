import { NextRequest, NextResponse } from "next/server";

import { describeIssue, onboardingProgress } from "@/lib/config-store";
import { isCrossSiteRequest } from "@/lib/csrf";
import { authorizeMetadata } from "@/lib/metadata-auth";
import { metadataResponse } from "@/lib/metadata-response";
import { isJsonObject, readJsonObject } from "@/lib/request-body";
import { onboarding } from "@/lib/schemas/onboarding";
import { managedOnly } from "@/lib/transport";

/**
 * Per-namespace onboarding progress for the "Getting started" checklist.
 *   GET /ui2/api/onboarding?namespace=<ns>
 *   PUT /ui2/api/onboarding   { namespace?, dismissed?, steps? }  (shallow-merged)
 *
 * Stores only non-derivable bits (dismissed flag + manual step marks); the
 * checklist derives most progress from live OpenBao state. Writes need a valid
 * session but not operator rights — dismissing/marking is benign UI state.
 */
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const unavailable = managedOnly();
  if (unavailable) return unavailable;
  const auth = await authorizeMetadata(req);
  if (auth.error) return auth.error;
  const { namespace: ns } = auth;
  return metadataResponse(async () => ({ onboarding: (await onboardingProgress.get(ns)) ?? {} }));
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
  const body = await readJsonObject(req, 16 * 1024);
  if (body instanceof Response) return body;
  const patch = onboarding.safeParse(body);
  if (!patch.success) {
    return NextResponse.json(
      { errors: [`invalid onboarding progress: ${describeIssue(patch.error)}`] },
      { status: 400 },
    );
  }
  return metadataResponse(async () => {
    const merged = await onboardingProgress.update(ns, (current) => ({
      ...current,
      ...patch.data,
      steps: { ...(isJsonObject(current.steps) ? current.steps : {}), ...patch.data.steps },
    }));
    return { onboarding: merged };
  });
}
