import { z } from "zod";

import { loginNamespace } from "@/lib/login-namespace";
import { normalizeDomain, safeAuthMount, safeBaoName } from "@/lib/oidc-domains";

/** A string run through a normalizer that answers null when the value is invalid. */
function normalized(normalize: (raw: string) => string | null, message: string) {
  return z.string().transform((raw, ctx) => {
    const value = normalize(raw);
    if (value !== null) return value;
    ctx.addIssue({ code: "custom", message });
    return z.NEVER;
  });
}

const roleName = normalized(safeBaoName, "is not a valid role name");

export const oidcDomainRoles = z.object({
  /** Existing mappings without a namespace apply to root. */
  namespace: normalized(loginNamespace, "is not a valid namespace").transform((ns) => ns || undefined).optional(),
  mount: normalized(safeAuthMount, "is not a valid auth mount").default("oidc"),
  roles: z.array(z.object({ domain: normalized(normalizeDomain, "is not a valid email domain"), role: roleName })),
  /** Unrestricted catch-all OIDC role name. Unknown emails use this. */
  fallbackRole: z.literal("").transform(() => undefined).or(roleName).optional(),
});
export type OidcDomainRoles = z.infer<typeof oidcDomainRoles>;

/** A PUT body: only known settings, null clears one. */
export const uiSettingsPatch = z.strictObject({
  branding: z
    .strictObject({
      title: z.string().optional(),
      subtitle: z.string().optional(),
      logoUrl: z.string().optional(),
      accent: z.string().optional(),
    })
    .nullish(),
  defaultLoginMethod: z.string().nullish(),
  hideTokenLogin: z.boolean().nullish(),
  loginMethodOrder: z.array(z.string()).nullish(),
  oidcDomainRoles: oidcDomainRoles.nullish(),
});

/** Reads as unset when malformed, so one bad presentation field cannot break the login page. */
function lenient<T extends z.ZodType>(schema: T) {
  return schema.optional().catch(undefined);
}

/** The stored settings. */
export const uiSettings = z.object({
  branding: lenient(
    z.object({
      title: lenient(z.string()),
      subtitle: lenient(z.string()),
      logoUrl: lenient(z.string()),
      accent: lenient(z.string()),
    }),
  ),
  defaultLoginMethod: lenient(z.string()),
  hideTokenLogin: lenient(z.boolean()),
  loginMethodOrder: lenient(z.array(z.string())),
  // Never lenient: rules that read as unset would let any role sign in.
  oidcDomainRoles: oidcDomainRoles.optional(),
});
export type UiSettings = z.infer<typeof uiSettings>;
