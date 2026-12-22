import { NextRequest, NextResponse } from "next/server";

import { isCrossSiteRequest } from "@/lib/csrf";
import { getConfig, setConfig } from "@/lib/ui-store";
import { authorizeMetadata } from "@/lib/metadata-auth";
import { metadataResponse } from "@/lib/metadata-response";
import { isJsonObject, readJsonObject } from "@/lib/request-body";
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

const key = (ns: string) => `onboarding::${ns}`;

type Onboarding = { dismissed?: boolean; steps?: Record<string, boolean> };

export async function GET(req: NextRequest) {
  const unavailable = managedOnly();
  if (unavailable) return unavailable;
  const auth = await authorizeMetadata(req);
  if (auth.error) return auth.error;
  const { namespace: ns } = auth;
  return metadataResponse(async () => ({ onboarding: (await getConfig<Onboarding>(key(ns))) ?? {} }));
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
  const { dismissed, steps } = body;
  if ((dismissed !== undefined && typeof dismissed !== "boolean") ||
      (steps !== undefined && (!isJsonObject(steps) || !Object.values(steps).every((v) => typeof v === "boolean")))) {
    return NextResponse.json({ errors: ["invalid onboarding progress"] }, { status: 400 });
  }
  return metadataResponse(async () => {
    const current = (await getConfig<Onboarding>(key(ns))) ?? {};
    const merged = {
      ...current,
      ...(dismissed !== undefined ? { dismissed } : {}),
      steps: { ...current.steps, ...steps },
    };
    await setConfig(key(ns), merged);
    return { onboarding: merged };
  });
}
