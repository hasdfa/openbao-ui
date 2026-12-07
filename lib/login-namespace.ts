import type { NextResponse } from "next/server";

import { safeAuthMount } from "@/lib/oidc-domains";

export function loginNamespace(raw: unknown): string | null {
  if (raw === undefined) return "";
  if (typeof raw !== "string") return null;
  const namespace = raw.trim().replace(/^\/+|\/+$/g, "");
  return namespace === "" ? "" : safeAuthMount(namespace);
}

/** Open the workspace where the user authenticated. The namespace switcher reads this cookie. */
export function withLoginNamespace(res: NextResponse, namespace: string) {
  res.cookies.set("bao_ns", namespace, { path: "/", maxAge: 60 * 60 * 24 * 30, sameSite: "lax" });
  return res;
}
