import { NextRequest, NextResponse } from "next/server";

import { isCrossSiteRequest } from "@/lib/csrf";
import { getConfig, updateConfig } from "@/lib/db";
import { loginNamespace } from "@/lib/login-namespace";
import { metadataResponse } from "@/lib/metadata-response";
import { isStringArray } from "@/lib/metadata-validation";
import {
  googleLoginHint,
  normalizeDomain,
  safeAuthMount,
  safeBaoName,
  type OidcDomainRoles,
} from "@/lib/oidc-domains";
import { isJsonObject, readJsonObject } from "@/lib/request-body";
import { configuredOrigin } from "@/lib/request-origin";
import { getToken } from "@/lib/session";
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

function parseOidcDomainRoles(
  raw: unknown,
): { spec: OidcDomainRoles } | { error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "oidcDomainRoles must be an object" };
  }
  const value = raw as Record<string, unknown>;
  const namespace = loginNamespace(value.namespace);
  if (namespace === null) return { error: "oidcDomainRoles.namespace is invalid" };
  const mount = safeAuthMount(typeof value.mount === "string" ? value.mount : "");
  if (!mount) return { error: "oidcDomainRoles.mount is invalid" };
  const rolesIn = Array.isArray(value.roles) ? value.roles : null;
  if (!rolesIn) return { error: "oidcDomainRoles.roles must be an array" };
  const roles: OidcDomainRoles["roles"] = [];
  for (const row of rolesIn) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      return { error: "oidcDomainRoles.roles entries must be objects" };
    }
    const rec = row as Record<string, unknown>;
    const domain = typeof rec.domain === "string" ? normalizeDomain(rec.domain) : null;
    const role = typeof rec.role === "string" ? safeBaoName(rec.role) : null;
    if (!domain || !role) return { error: "oidcDomainRoles.roles need a domain and role" };
    roles.push({ domain, role });
  }
  const fallbackRole =
    typeof value.fallbackRole === "string" ? safeBaoName(value.fallbackRole) ?? undefined : undefined;
  return { spec: { ...(namespace ? { namespace } : {}), mount, roles, fallbackRole } };
}

const CONFIG_KEY = "ui";
const BRANDING_KEYS = new Set(["title", "subtitle", "logoUrl", "accent"]);
const WRITABLE_KEYS = new Set(["branding", "defaultLoginMethod", "hideTokenLogin", "loginMethodOrder", "oidcDomainRoles"]);

type UiConfig = Record<string, unknown>;

async function publicConfig() {
  const cfg = (await getConfig<UiConfig>(CONFIG_KEY)) ?? {};
  const pub: UiConfig = {};
  if (typeof cfg.defaultLoginMethod === "string") pub.defaultLoginMethod = cfg.defaultLoginMethod;
  if (typeof cfg.hideTokenLogin === "boolean") pub.hideTokenLogin = cfg.hideTokenLogin;
  if (isStringArray(cfg.loginMethodOrder)) pub.loginMethodOrder = cfg.loginMethodOrder;
  if (isJsonObject(cfg.branding)) {
    pub.branding = Object.fromEntries(Object.entries(cfg.branding)
      .filter(([field, value]) => BRANDING_KEYS.has(field) && typeof value === "string"));
  }
  // Surface the OPENBAO_UI_PUBLIC_URL override (if set) so client-side setup —
  // e.g. the Google wizard registering allowed_redirect_uris — derives the same
  // redirect URI the server's login route will send, instead of the browser's
  // origin. Env-derived and read-only; not persisted via PUT.
  const publicUrl = configuredOrigin();
  if (publicUrl) pub.publicUrl = publicUrl;
  const spec = cfg.oidcDomainRoles as OidcDomainRoles | undefined;
  if (spec) {
    pub.oidcNeedsEmail = googleLoginHint(spec.roles ?? [], spec.fallbackRole).askEmail;
  }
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
  if (Object.keys(body).some((key) => !WRITABLE_KEYS.has(key))) {
    return NextResponse.json({ errors: ["unknown or read-only login setting"] }, { status: 400 });
  }
  const { branding, defaultLoginMethod, hideTokenLogin, loginMethodOrder } = body;
  if ((branding != null && (!isJsonObject(branding) ||
      !Object.entries(branding).every(([key, value]) => BRANDING_KEYS.has(key) && typeof value === "string"))) ||
      (defaultLoginMethod != null && typeof defaultLoginMethod !== "string") ||
      (hideTokenLogin != null && typeof hideTokenLogin !== "boolean") ||
      (loginMethodOrder != null && !isStringArray(loginMethodOrder))) {
    return NextResponse.json({ errors: ["invalid login settings"] }, { status: 400 });
  }

  if ("oidcDomainRoles" in body && body.oidcDomainRoles != null) {
    const parsed = parseOidcDomainRoles(body.oidcDomainRoles);
    if ("error" in parsed) {
      return NextResponse.json({ errors: [parsed.error] }, { status: 400 });
    }
    body.oidcDomainRoles = parsed.spec;
  }

  return metadataResponse(async () => {
    const merged = await updateConfig<UiConfig>(CONFIG_KEY, (current) => {
      const next: UiConfig = { ...current, ...body };
      for (const [key, value] of Object.entries(body)) {
        if (value === null) delete next[key];
      }
      return next;
    });
    return { config: merged };
  });
}
