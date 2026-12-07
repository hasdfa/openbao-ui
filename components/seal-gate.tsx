"use client";

import { Meter } from "@cloudflare/kumo/primitives/meter";
import { Lock, ShieldAlert } from "lucide-react";
import * as React from "react";
import { LayerCard } from "@cloudflare/kumo/components/layer-card";
import { Label } from "@cloudflare/kumo/components/label";

import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/copy-button";
import { Input } from "@/components/ui/input";

type SealStatus = {
  initialized: boolean;
  recovery_seal?: boolean;
  migration?: boolean;
  sealed: boolean;
  t: number;
  n: number;
  progress: number;
  version?: string;
};

// sys/seal-status, sys/init and sys/unseal are unauthenticated, so we hit the
// raw /v1 proxy directly (no token). This gate renders the bootstrap flows
// (initialize / unseal) before falling through to the login form.
async function getStatus(): Promise<SealStatus | null> {
  try {
    const res = await fetch("/v1/sys/seal-status");
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export function SealGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = React.useState<SealStatus | null | undefined>(
    undefined,
  );
  const reload = React.useCallback(async () => setStatus(await getStatus()), []);
  React.useEffect(() => {
    reload();
  }, [reload]);

  if (status === undefined) {
    return <Centered><p className="text-sm text-muted-foreground">Connecting…</p></Centered>;
  }
  // status === null means seal-status was unreachable; let the login form try.
  if (status && !status.initialized) {
    return <Centered><InitWizard recovery={status.recovery_seal === true} onDone={reload} /></Centered>;
  }
  if (status?.sealed && status.recovery_seal) {
    return (
      <Centered>
        <LayerCard className="w-full max-w-sm">
          <header className="flex flex-col gap-1.5 p-6">
            <h1 className="font-semibold tracking-tight">OpenBao is sealed</h1>
            <p className="text-sm text-kumo-subtle">
              {status.migration
                ? "Complete the seal migration with the OpenBao operator CLI."
                : "This instance uses auto-unseal. Wait for the seal provider, then check again."}
            </p>
          </header>
          <div className="px-6 pb-6"><Button onClick={reload}>Check status</Button></div>
        </LayerCard>
      </Centered>
    );
  }
  if (status && status.sealed) {
    return <Centered><UnsealFlow status={status} onChange={reload} /></Centered>;
  }
  return <>{children}</>;
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/40 p-4">
      {children}
    </main>
  );
}

function InitWizard({ recovery, onDone }: { recovery: boolean; onDone: () => void }) {
  const [shares, setShares] = React.useState("5");
  const [threshold, setThreshold] = React.useState("3");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<{ keys: string[]; root_token: string } | null>(null);

  async function init(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/v1/sys/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(recovery
          ? { recovery_shares: Number(shares), recovery_threshold: Number(threshold) }
          : { secret_shares: Number(shares), secret_threshold: Number(threshold) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.errors?.join(", ") ?? "Initialization failed");
        return;
      }
      const keys = recovery ? data.recovery_keys_base64 ?? data.recovery_keys : data.keys_base64 ?? data.keys;
      setResult({ keys, root_token: data.root_token });
    } catch {
      setError("Could not reach OpenBao");
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <LayerCard className="w-full max-w-lg">
        <header className="flex flex-col gap-1.5 p-6">
          <h1 className="font-semibold tracking-tight flex items-center gap-2 text-xl">
            <ShieldAlert className="size-5 text-amber-500" /> Save your keys
          </h1>
          <p className="text-sm text-kumo-subtle">
            These {recovery ? "recovery" : "unseal"} keys and the root token are shown <strong>once</strong>.
            Store them securely now — they cannot be recovered.
          </p>
        </header>
        <div className="px-6 pb-6 flex flex-col gap-4">
          <div>
            <Label>{recovery ? "Recovery keys" : "Unseal keys"} ({result.keys.length})</Label>
            <ul className="mt-2 flex flex-col gap-1">
              {result.keys.map((k, i) => (
                <li key={i} className="flex items-center gap-2 rounded-md border bg-muted/50 p-2">
                  <code className="min-w-0 flex-1 truncate text-xs">{k}</code>
                  <CopyButton value={k} />
                </li>
              ))}
            </ul>
          </div>
          <div>
            <Label>Root token</Label>
            <div className="mt-2 flex items-center gap-2 rounded-md border bg-muted/50 p-2">
              <code className="min-w-0 flex-1 truncate text-sm">{result.root_token}</code>
              <CopyButton value={result.root_token} />
            </div>
          </div>
          <Button onClick={onDone}>I&apos;ve saved them — continue to {recovery ? "sign in" : "unseal"}</Button>
        </div>
      </LayerCard>
    );
  }

  return (
    <LayerCard className="w-full max-w-sm">
      <header className="flex flex-col gap-1.5 p-6">
        <h1 className="font-semibold tracking-tight text-xl">Initialize OpenBao</h1>
        <p className="text-sm text-kumo-subtle">
          {recovery
            ? "This instance uses auto-unseal. Choose the number of recovery shares and how many are needed for recovery operations."
            : "This instance is new. Choose how the master key is split into unseal key shares."}
        </p>
      </header>
      <div className="px-6 pb-6">
        <form onSubmit={init} className="flex flex-col gap-4">
          <div className="flex gap-3">
            <div className="flex flex-1 flex-col gap-2">
              <Label htmlFor="shares">{recovery ? "Recovery shares" : "Key shares"}</Label>
              <Input id="shares" value={shares} onChange={(e) => setShares(e.target.value)} />
            </div>
            <div className="flex flex-1 flex-col gap-2">
              <Label htmlFor="threshold">Threshold</Label>
              <Input id="threshold" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
            </div>
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" disabled={busy}>
            {busy ? "Initializing…" : "Initialize"}
          </Button>
        </form>
      </div>
    </LayerCard>
  );
}

function UnsealFlow({
  status,
  onChange,
}: {
  status: SealStatus;
  onChange: () => void;
}) {
  const [key, setKey] = React.useState("");
  const [progress, setProgress] = React.useState(status.progress);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/v1/sys/unseal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: key.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.errors?.join(", ") ?? "Invalid key");
        return;
      }
      setKey("");
      setProgress(data.progress ?? 0);
      if (!data.sealed) onChange(); // fully unsealed -> fall through to login
    } catch {
      setError("Could not reach OpenBao");
    } finally {
      setBusy(false);
    }
  }

  return (
    <LayerCard className="w-full max-w-sm">
      <header className="flex flex-col gap-1.5 p-6">
        <h1 className="font-semibold tracking-tight flex items-center gap-2 text-xl">
          <Lock className="size-5 text-destructive" /> Unseal OpenBao
        </h1>
        <p className="text-sm text-kumo-subtle">
          Enter unseal key shares one at a time. {status.t} of {status.n}{" "}
          required.
        </p>
      </header>
      <div className="px-6 pb-6">
        <Meter.Root value={progress} max={status.t} aria-label="Unseal key shares">
          <Meter.Track className="mb-3 h-2 w-full overflow-hidden rounded-full bg-muted">
            <Meter.Indicator className="h-full bg-primary transition-[width]" />
          </Meter.Track>
        </Meter.Root>
        <p className="mb-3 text-xs text-muted-foreground">
          Progress: {progress} / {status.t}
        </p>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="key">Unseal key</Label>
            <Input
              id="key"
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              autoComplete="off"
            />
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" disabled={busy || !key.trim()}>
            {busy ? "Submitting…" : "Submit key"}
          </Button>
        </form>
      </div>
    </LayerCard>
  );
}
