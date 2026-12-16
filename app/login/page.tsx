"use client";

import { LogIn } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { Logo } from "@/components/logo";
import { SealGate } from "@/components/seal-gate";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Disclosure } from "@/components/ui/disclosure";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BaoError, readApiJson, responseError } from "@/lib/bao-client";
import { authType } from "@/lib/auth-methods";
import { API_BASE, BASE_PATH } from "@/lib/base-path";
import { useTransport } from "@/lib/transport-context";
import { safeNext } from "@/lib/login-redirect";


const LOGIN_ENDPOINT = `${API_BASE}/auth/login`;
const OIDC_START = `${API_BASE}/auth/oidc/start`;

const METHODS = [
  { value: "token", label: "Token" },
  { value: "userpass", label: "Username & Password" },
  { value: "ldap", label: "LDAP" },
  { value: "approle", label: "AppRole" },
  { value: "oidc", label: "OIDC / JWT" },
];

type DiscoveredMethod = { path: string; type: string; description?: string };

type Branding = {
  title?: string;
  subtitle?: string;
  logoUrl?: string;
  accent?: string;
};
type UiConfig = {
  branding?: Branding;
  defaultLoginMethod?: string;
};

const noSubscribe = () => () => {};
function readNsCookie(): string {
  const m = document.cookie.match(/(?:^|; )bao_ns=([^;]*)/);
  try {
    return m ? decodeURIComponent(m[1]) : "";
  } catch {
    return "";
  }
}

export default function LoginPage() {
  const { hardened } = useTransport();
  const form = <Suspense fallback={null}><LoginForm /></Suspense>;
  return hardened ? form : <SealGate>{form}</SealGate>;
}

async function startOidc(
  mount: string,
  namespace: string,
  opts: { role?: string; hd?: string; email?: string } = {},
): Promise<{ authUrl?: string; error?: string; needsEmail?: boolean }> {
  try {
    const res = await fetch(OIDC_START, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mount: mount || undefined,
        namespace,
        role: opts.role || undefined,
        hd: opts.hd || undefined,
        email: opts.email || undefined,
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.status === 400 && data?.needsEmail === true) return { needsEmail: true };
    if (!res.ok) throw responseError(res.status, data);
    return { authUrl: data?.authUrl };
  } catch (err) {
    return { error: err instanceof BaoError ? err.message : "Network error — is OpenBao reachable?" };
  }
}

function LoginForm() {
  const client = useQueryClient();
  const { hardened } = useTransport();
  const search = useSearchParams();
  const [method, setMethod] = useState("token");
  const [f, setF] = useState({
    token: "",
    username: "",
    password: "",
    roleId: "",
    secretId: "",
    mount: "",
    role: "",
  });
  const [error, setError] = useState<string | null>(search.get("error") || null);
  const [loading, setLoading] = useState(false);
  const [pendingOidc, setPendingOidc] = useState<{ mount: string } | null>(null);
  const [workEmail, setWorkEmail] = useState("");
  // Prefilled from the app's namespace cookie (read after hydration, so server
  // and client agree); hidden behind a link for root users.
  const cookieNs = useSyncExternalStore(noSubscribe, readNsCookie, () => "");
  const [typedNs, setNamespace] = useState<string | null>(null);
  const namespace = typedNs ?? cookieNs;
  const [nsOpened, setShowNs] = useState(false);
  const showNs = nsOpened || !!cookieNs;

  // Login customization: discovered (unauth) methods + branding/default.
  const [cfg, setCfg] = useState<UiConfig>({});

  const { data: discovered } = useQuery({
    queryKey: ["public-auth-methods", namespace.trim()],
    queryFn: async ({ signal }): Promise<DiscoveredMethod[]> => {
      const res = await fetch(`${API_BASE}/auth/methods`, {
        headers: { "X-Vault-Namespace": namespace.trim() }, signal,
      });
      return res.ok ? (await res.json()).methods : [];
    },
  });

  useEffect(() => {
    fetch(`${API_BASE}/ui-config`)
      .then((r) => (r.ok ? r.json() : { config: {} }))
      .then((d) => setCfg(d.config ?? {}))
      .catch(() => {});
  }, []);

  // Only true OIDC (redirect-flow) methods become prominent buttons; the
  // default method (if any) is promoted to the front.
  const oidcMethods = useMemo(() => {
    const list = (discovered ?? []).filter((m) => authType(m.type) === "oidc");
    const def = cfg.defaultLoginMethod?.replace(/\/$/, "");
    return [...list].sort((a, b) => {
      const am = a.path.replace(/\/$/, "");
      const bm = b.path.replace(/\/$/, "");
      return am === def ? -1 : bm === def ? 1 : 0;
    });
  }, [discovered, cfg.defaultLoginMethod]);

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((s) => ({ ...s, [k]: e.target.value }));

  async function redirectOidc(
    mount: string,
    opts: { role?: string; hd?: string; email?: string } = {},
  ) {
    setLoading(true);
    const { authUrl, error: startError, needsEmail } = await startOidc(mount, namespace.trim(), opts);
    if (needsEmail) {
      setPendingOidc({ mount });
      setWorkEmail("");
      setLoading(false);
      return;
    }
    if (startError || !authUrl) {
      setError(
        startError ??
          "OpenBao returned no sign-in URL — check the OIDC role's allowed_redirect_uris.",
      );
      setLoading(false);
      return;
    }
    window.location.href = authUrl;
  }

  function oidcButton(mount: string) {
    setError(null);
    void redirectOidc(mount);
  }

  function submitWorkEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingOidc) return;
    setError(null);
    void redirectOidc(pendingOidc.mount, { email: workEmail });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (method === "oidc") {
        await redirectOidc(f.mount, { role: f.role });
        return;
      }

      const payload: Record<string, unknown> = { method, namespace: namespace.trim() };
      if (method === "token") payload.token = f.token;
      if (method === "userpass")
        Object.assign(payload, { username: f.username, password: f.password, mount: f.mount || undefined });
      if (method === "ldap")
        Object.assign(payload, { username: f.username, password: f.password, mount: f.mount || undefined });
      if (method === "approle")
        Object.assign(payload, { roleId: f.roleId, secretId: f.secretId, mount: f.mount || undefined });

      const res = await fetch(LOGIN_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      await readApiJson(res);
      await client.cancelQueries();
      client.clear();
      window.location.replace(safeNext(search.get("next")));
    } catch (err) {
      setError(err instanceof BaoError ? err.message : "Network error — is OpenBao reachable?");
    } finally {
      setLoading(false);
    }
  }

  const branding = cfg.branding ?? {};
  const title = branding.title || "Sign in to OpenBao";
  const subtitle = branding.subtitle || "Authenticate to manage your secrets.";
  const hasPrimary = oidcMethods.length > 0;

  const credentialForm = (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="method">Method</Label>
        <select
          id="method"
          value={method}
          onChange={(e) => {
            setMethod(e.target.value);
            setError(null);
          }}
          className="h-9 rounded-md border bg-transparent px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {METHODS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
      </div>

      {method === "token" ? (
        <Field label="Token">
          <Input id="token" type="password" autoComplete="off" placeholder="s.xxxx or root" value={f.token} onChange={set("token")} />
        </Field>
      ) : null}

      {method === "userpass" || method === "ldap" ? (
        <>
          <Field label="Mount path (optional)">
            <Input placeholder={method} value={f.mount} onChange={set("mount")} className="font-mono" />
          </Field>
          <Field label="Username">
            <Input id="username" autoComplete="username" value={f.username} onChange={set("username")} />
          </Field>
          <Field label="Password">
            <Input id="password" type="password" autoComplete="current-password" value={f.password} onChange={set("password")} />
          </Field>
        </>
      ) : null}

      {method === "approle" ? (
        <>
          <Field label="Mount path">
            <Input placeholder="approle" value={f.mount} onChange={set("mount")} className="font-mono" />
          </Field>
          <Field label="Role ID">
            <Input value={f.roleId} onChange={set("roleId")} className="font-mono" />
          </Field>
          <Field label="Secret ID">
            <Input type="password" value={f.secretId} onChange={set("secretId")} className="font-mono" />
          </Field>
        </>
      ) : null}

      {method === "oidc" ? (
        <>
          <Field label="Mount path">
            <Input placeholder="oidc" value={f.mount} onChange={set("mount")} className="font-mono" />
          </Field>
          <Field label="Role (optional)">
            <Input value={f.role} onChange={set("role")} className="font-mono" />
          </Field>
        </>
      ) : null}

      <Button type="submit" disabled={loading}>
        {loading ? "Signing in…" : method === "oidc" ? "Continue with OIDC" : "Sign in"}
      </Button>
    </form>
  );

  return (
    <main className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-muted/30 to-muted/60 p-4">
      <Card className="w-full max-w-sm overflow-hidden rounded-2xl shadow-xl duration-200 ease-out animate-in fade-in-0">
        {branding.accent ? (
          <div className="h-1.5 w-full" style={{ backgroundColor: branding.accent }} />
        ) : null}
        <CardHeader>
          {branding.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={branding.logoUrl} alt={title} className="mx-auto mb-2 h-16 w-auto" />
          ) : (
            <Logo variant="vertical" className="mx-auto mb-2 h-20 w-auto" />
          )}
          <CardTitle className="text-center text-xl">{title}</CardTitle>
          <CardDescription className="text-center">{subtitle}</CardDescription>
          {hardened && <p className="text-sm text-muted-foreground">To initialize or unseal this instance, use the OpenBao operator CLI.</p>}
        </CardHeader>
        <CardContent>
          <div className="mb-4">
            {showNs ? (
              <Field label="Namespace" htmlFor="namespace">
                <Input
                  id="namespace"
                  placeholder="root"
                  value={namespace}
                  onChange={(e) => {
                    setNamespace(e.target.value);
                    setPendingOidc(null);
                    setError(null);
                  }}
                  className="font-mono"
                  autoComplete="off"
                  disabled={loading}
                />
              </Field>
            ) : (
              <button
                type="button"
                onClick={() => setShowNs(true)}
                className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                Choose a namespace…
              </button>
            )}
          </div>
          {error ? (
            <p
              key={error}
              role="alert"
              className="mb-4 text-sm text-destructive duration-200 ease-out animate-in fade-in-0 slide-in-from-top-1"
            >
              {error}
            </p>
          ) : null}

          {pendingOidc ? (
            <form onSubmit={submitWorkEmail} className="flex flex-col gap-4">
              <Field label="Work email" htmlFor="work-email">
                <Input
                  id="work-email"
                  type="email"
                  autoComplete="username"
                  autoFocus
                  value={workEmail}
                  onChange={(e) => setWorkEmail(e.target.value)}
                  placeholder="you@acme.com"
                />
              </Field>
              <p className="text-xs text-muted-foreground">
                Used to pick the role for your domain. OpenBao still checks the
                Google account that signs in.
              </p>
              <Button type="submit" disabled={loading || !workEmail.trim()}>
                {loading ? "Signing in…" : "Continue with Google"}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={loading}
                onClick={() => {
                  setPendingOidc(null);
                  setError(null);
                }}
              >
                Back
              </Button>
            </form>
          ) : hasPrimary ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                {oidcMethods.map((m) => (
                  <Button
                    key={m.path}
                    type="button"
                    disabled={loading}
                    onClick={() => oidcButton(m.path.replace(/\/$/, ""))}
                    style={
                      branding.accent ? { backgroundColor: branding.accent } : undefined
                    }
                  >
                    <LogIn /> {m.description || `Continue with ${m.path.replace(/\/$/, "")}`}
                  </Button>
                ))}
              </div>
              <Disclosure label="Other ways to sign in">{credentialForm}</Disclosure>
            </div>
          ) : (
            credentialForm
          )}
        </CardContent>
      </Card>
    </main>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}
