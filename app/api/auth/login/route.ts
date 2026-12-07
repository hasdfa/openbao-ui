import { NextResponse } from "next/server";

import { isCrossSiteRequest } from "@/lib/csrf";
import { openbao, OpenBaoRequestError } from "@/lib/openbao";
import { safeAuthMount } from "@/lib/oidc-domains";
import { AttemptLimiter } from "@/lib/rate-limit";
import { readJsonObject } from "@/lib/request-body";
import { setToken } from "@/lib/session";

const loginLimiter = new AttemptLimiter(10);

// Same cookie the client's namespace switcher writes (lib/namespace.tsx).
const NS_COOKIE = "bao_ns";
const NS_PATH = /^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/;

/** Open the app in the namespace the user signed in to, so requests aren't sent to root. */
function withNamespace(res: NextResponse, namespace: string): NextResponse {
  res.cookies.set(NS_COOKIE, namespace, {
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
    sameSite: "lax",
  });
  return res;
}

/**
 * POST /ui2/api/auth/login
 *
 * Validates credentials against OpenBao server-side, then stores the resulting
 * token in an httpOnly cookie. The raw token never reaches client JS.
 */
export async function POST(req: Request) {
  if (isCrossSiteRequest(req)) {
    return NextResponse.json({ error: "cross-site request blocked" }, { status: 403 });
  }
  const body = await readJsonObject(req, 16 * 1024);
  if (body instanceof Response) return body;
  if ((body.namespace !== undefined && typeof body.namespace !== "string") ||
      (body.mount !== undefined && typeof body.mount !== "string")) {
    return NextResponse.json({ error: "Invalid login parameters" }, { status: 400 });
  }
  const namespace = (body.namespace ?? "").trim().replace(/^\/+|\/+$/g, "");
  if (namespace && (!NS_PATH.test(namespace) || namespace.split("/").some(part => part === "." || part === ".."))) {
    return NextResponse.json({ error: "Invalid namespace path" }, { status: 400 });
  }
  const method = body.method;
  if (method !== "token" && method !== "userpass" && method !== "ldap" && method !== "approle") {
    return NextResponse.json({ error: "Unknown auth method" }, { status: 400 });
  }
  const mount = safeAuthMount(body.mount || method);
  if (!mount) return NextResponse.json({ error: "Invalid auth mount" }, { status: 400 });
  const limited = () => NextResponse.json({ error: "Too many sign-in attempts. Try again in a minute." }, { status: 429 });
  const ns = namespace || undefined;

  try {
    if (method === "token") {
      const token = typeof body.token === "string" && body.token.trim();
      if (!token) {
        return NextResponse.json({ error: "Token is required" }, { status: 400 });
      }
      const success = loginLimiter.reserve(["token", token]);
      if (!success) return limited();
      const lookup = await openbao.lookupSelf(token, ns);
      success();
      await setToken(token, lookup.data.ttl);
      return withNamespace(
        NextResponse.json({ displayName: lookup.data.display_name, policies: lookup.data.policies }),
        namespace,
      );
    }

    if (method === "userpass" || method === "ldap") {
      const { username, password } = body;
      if (typeof username !== "string" || !username || username === "." || username === ".." ||
          typeof password !== "string" || !password) {
        return NextResponse.json(
          { error: "Username and password are required" },
          { status: 400 },
        );
      }
      const success = loginLimiter.reserve([method, namespace, mount, username.toLowerCase()]);
      if (!success) return limited();
      const res =
        method === "ldap"
          ? await openbao.ldapLogin(mount, username, password, ns)
          : await openbao.userpassLogin(mount, username, password, ns);
      success();
      await setToken(res.auth.client_token, res.auth.lease_duration, true);
      return withNamespace(
        NextResponse.json({ displayName: username, policies: res.auth.policies }),
        namespace,
      );
    }

    const { roleId, secretId } = body;
    if (typeof roleId !== "string" || !roleId || typeof secretId !== "string" || !secretId) {
      return NextResponse.json(
        { error: "Role ID and Secret ID are required" },
        { status: 400 },
      );
    }
    const success = loginLimiter.reserve(["approle", namespace, mount, roleId]);
    if (!success) return limited();
    const res = await openbao.approleLogin(
      mount,
      roleId,
      secretId,
      ns,
    );
    success();
    await setToken(res.auth.client_token, res.auth.lease_duration, true);
    return withNamespace(
      NextResponse.json({ displayName: "approle", policies: res.auth.policies }),
      namespace,
    );
  } catch (err) {
    if (err instanceof OpenBaoRequestError) {
      // 400/403 from OpenBao -> surface as an auth failure.
      const status = err.status === 403 || err.status === 400 ? 401 : 502;
      return NextResponse.json({ error: status === 401 ? "Invalid credentials" : "Could not authenticate with OpenBao" }, { status });
    }
    return NextResponse.json(
      { error: "Could not reach OpenBao" },
      { status: 502 },
    );
  }
}
