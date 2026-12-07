import { createHash } from "node:crypto";

const secure = process.env.NODE_ENV === "production";
const prefix = secure ? "__Host-" : "";

export const COOKIE_NAME = process.env.BAO_COOKIE_NAME ?? prefix + "bao_token";
export const OIDC_COOKIE_PREFIX = prefix + "bao_oidc_tx_";
export function oidcCookieName(state: string) {
  return OIDC_COOKIE_PREFIX + createHash("sha256").update(state).digest("base64url");
}
export const cookieOptions = { secure, httpOnly: true, sameSite: "lax", path: "/" } as const;
