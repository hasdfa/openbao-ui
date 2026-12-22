import { NextRequest, NextResponse } from "next/server";

import { describeIssue, uiSettingsStore } from "@/lib/config-store";
import { isCrossSiteRequest } from "@/lib/csrf";
import { metadataResponse } from "@/lib/metadata-response";
import { googleLoginHint } from "@/lib/oidc-domains";
import { readJsonObject } from "@/lib/request-body";
import { configuredOrigin } from "@/lib/request-origin";
import { uiSettingsPatch } from "@/lib/schemas/ui-settings";
import { getToken } from "@/lib/session";
import type { UiConfig } from "@/lib/ui-config";
import { requireOperator } from "@/lib/ui-admin";

/**
 * UI configuration (branding + login customization).
 *   GET  /ui2/api/ui-config  — PUBLIC, returns only whitelisted presentation
 *                             fields so the unauthenticated login page can brand
 *                             itself. Never returns secrets.
 *   PUT  /ui2/api/ui-config  — root-namespace operator only. This is a single
 *                             server-global blob (one CONFIG_KEY, not
 *                             per-namespace), so authorization is checked in the
 *                             root namespace regardless of the caller's current
 *                             namespace — a child-namespace operator must not be
 *                             able to change server-wide login branding.
 *                             Omitted keys are kept. Explicit null clears a key.
 *
 * Phase 1 establishes the route + store; Phase 2 (login customization) fills in
 * branding/default-method/ordering on top of it.
 */
export const dynamic = "force-dynamic";

async function publicConfig(): Promise<UiConfig> {
  const { oidcDomainRoles: rules, ...pub }: UiConfig = (await uiSettingsStore.get(null)) ?? {};
  // Surface the OPENBAO_UI_PUBLIC_URL override (if set) so client-side setup —
  // e.g. the Google wizard registering allowed_redirect_uris — derives the same
  // redirect URI the server's login route will send, instead of the browser's
  // origin. Env-derived and read-only; not persisted via PUT.
  const publicUrl = configuredOrigin();
  if (publicUrl) pub.publicUrl = publicUrl;
  if (rules) pub.oidcNeedsEmail = googleLoginHint(rules.roles, rules.fallbackRole).askEmail;
  return pub;
}

export async function GET() {
  return metadataResponse(async () => ({ config: await publicConfig() }));
}

export async function PUT(req: NextRequest) {
  const token = await getToken();
  if (!token) {
    return NextResponse.json({ errors: ["not authenticated"] }, { status: 401 });
  }
  if (isCrossSiteRequest(req)) {
    return NextResponse.json(
      { errors: ["cross-site request blocked"] },
      { status: 403 },
    );
  }
  // Global setting → require mount-management capability in the ROOT namespace,
  // not whatever namespace the caller is currently browsing.
  const denied = await requireOperator(token, "");
  if (denied) return denied;

  const body = await readJsonObject(req, 16 * 1024);
  if (body instanceof Response) return body;
  const patch = uiSettingsPatch.safeParse(body);
  if (!patch.success) {
    return NextResponse.json({ errors: [`invalid login settings: ${describeIssue(patch.error)}`] }, { status: 400 });
  }

  return metadataResponse(async () => {
    const merged = await uiSettingsStore.update(null, (current) =>
      Object.fromEntries(Object.entries({ ...current, ...patch.data }).filter(([, value]) => value !== null)),
    );
    return { config: merged };
  });
}
