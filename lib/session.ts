import { cookies } from "next/headers";

import { COOKIE_NAME, LEGACY_ISSUED_COOKIE, cookieOptions } from "@/lib/session-cookies";

// Expire the former default on sign-in or logout, without trusting it as a credential.
const previousName = process.env.BAO_COOKIE_NAME ?? "bao_token";
const sessionNames = new Set([COOKIE_NAME, LEGACY_ISSUED_COOKIE, previousName]);

export async function getToken() {
  const store = await cookies();
  return store.get(LEGACY_ISSUED_COOKIE)?.value || store.get(COOKIE_NAME)?.value;
}

export async function setToken(token: string, ttl: number) {
  const store = await cookies();
  for (const other of sessionNames) {
    if (other !== COOKIE_NAME && store.has(other)) store.set(other, "", { ...cookieOptions, maxAge: 0 });
  }
  store.set(COOKIE_NAME, token, { ...cookieOptions, maxAge: ttl > 0 ? ttl : undefined });
}

export async function clearToken() {
  const store = await cookies();
  for (const name of sessionNames) {
    if (store.has(name)) store.set(name, "", { ...cookieOptions, maxAge: 0 });
  }
}
