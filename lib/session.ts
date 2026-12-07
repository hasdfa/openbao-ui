import { cookies } from "next/headers";

import { COOKIE_NAME, ISSUED_COOKIE_NAME, cookieOptions } from "@/lib/session-cookies";

// Expire the former default on sign-in or logout, without trusting it as a credential.
const previousName = process.env.BAO_COOKIE_NAME ?? "bao_token";
const sessionNames = new Set([COOKIE_NAME, ISSUED_COOKIE_NAME, previousName]);

export async function getSessionToken() {
  const store = await cookies();
  const issued = store.get(ISSUED_COOKIE_NAME)?.value;
  if (issued) return { token: issued, issued: true };
  const token = store.get(COOKIE_NAME)?.value;
  if (token) return { token, issued: false };
}

export async function getToken() {
  return (await getSessionToken())?.token;
}

export async function setToken(token: string, ttl: number, issued = false) {
  const store = await cookies();
  const name = issued ? ISSUED_COOKIE_NAME : COOKIE_NAME;
  for (const other of sessionNames) {
    if (other !== name && store.has(other)) store.set(other, "", { ...cookieOptions, maxAge: 0 });
  }
  store.set(name, token, { ...cookieOptions, maxAge: ttl > 0 ? ttl : undefined });
}

export async function clearToken() {
  const store = await cookies();
  for (const name of sessionNames) {
    if (store.has(name)) store.set(name, "", { ...cookieOptions, maxAge: 0 });
  }
}
