"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { API_BASE } from "@/lib/base-path";
import { readApiJson } from "@/lib/bao-client";
import { type OidcDomainRoles } from "@/lib/oidc-domains";

// Client access to UI configuration (/ui2/api/ui-config). Phase 1 wires the
// plumbing; Phase 2 (login customization) populates branding / default method.

/**
 * Browser-side OIDC callback URL used when registering a role's
 * allowed_redirect_uris. Prefers the server's OPENBAO_UI_PUBLIC_URL override
 * (echoed into ui-config as `publicUrl`) over window.location.origin, so setup
 * registers the exact redirect URI the login route will later send.
 */
export function oidcCallbackUrl(publicUrl?: string): string {
  const origin =
    publicUrl?.replace(/\/$/, "") ||
    (typeof window !== "undefined" ? window.location.origin : "");
  return `${origin}${API_BASE}/auth/oidc/callback`;
}

export type UiConfig = {
  branding?: {
    title?: string;
    subtitle?: string;
    logoUrl?: string;
    accent?: string;
  };
  defaultLoginMethod?: string;
  hideTokenLogin?: boolean;
  loginMethodOrder?: string[];
  /** Write-only from the Google wizard. GET strips the map and exposes
   *  `oidcNeedsEmail` instead so the login page does not learn domain names. */
  oidcDomainRoles?: OidcDomainRoles;
  /** Derived: login should collect work email before starting OIDC. */
  oidcNeedsEmail?: boolean;
  /** Read-only echo of the OPENBAO_UI_PUBLIC_URL env override, when set. Lets
   *  client-side OIDC setup register the same redirect origin the server uses. */
  publicUrl?: string;
};

export function useUiConfig() {
  return useQuery({
    queryKey: ["ui-config"],
    queryFn: async (): Promise<UiConfig> => {
      const res = await fetch(`${API_BASE}/ui-config`);
      const { config } = await readApiJson<{ config: UiConfig }>(res);
      if (!config || typeof config !== "object" || Array.isArray(config)) {
        throw new Error("Could not read login settings");
      }
      return config;
    },
    staleTime: 60_000,
  });
}

export function useSetUiConfig() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Settings saved" },
    mutationFn: async (patch: {
      [K in Exclude<keyof UiConfig, "publicUrl" | "oidcNeedsEmail">]?: UiConfig[K] | null;
    }) => {
      const res = await fetch(`${API_BASE}/ui-config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      return readApiJson(res);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ui-config"] }),
  });
}
