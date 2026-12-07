const secure = process.env.NODE_ENV === "production";
const prefix = secure ? "__Host-" : "";

export const COOKIE_NAME = process.env.BAO_COOKIE_NAME ?? prefix + "bao_token";
export const LEGACY_ISSUED_COOKIE = COOKIE_NAME + "_issued";
export const OIDC_NONCE = prefix + "bao_oidc_nonce";
export const OIDC_MOUNT = prefix + "bao_oidc_mount";
export const cookieOptions = { secure, httpOnly: true, sameSite: "lax", path: "/" } as const;
