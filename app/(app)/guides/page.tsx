"use client";

import { useIntegrationOrigin, useTransport } from "@/lib/transport-context";
import { BookOpen, Wand2 } from "lucide-react";
import * as React from "react";

import { CopyButton } from "@/components/copy-button";
import { EmptyState } from "@/components/empty-state";
import { IssueCredentialDialog } from "@/components/issue-credential-dialog";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label as FieldLabel } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useNamespace } from "@/lib/namespace";
import { cliEnvironment, buildAppRoleSetup, buildSnippets, type GuideAuth } from "@/lib/guides";
import { useKvIsV2, useMounts } from "@/lib/kv";
import { labelKey, useLabels } from "@/lib/labels";
import { cn } from "@/lib/utils";

export default function GuidesPage() {
  const { data: mounts, isLoading } = useMounts();
  const { data: labels } = useLabels();
  const { raw } = useTransport();
  const [issuing, setIssuing] = React.useState(false);

  // "Environments" are the KV engines you can read secrets from; raw mode names each by its path.
  const envs = Object.entries(mounts ?? {})
    .filter(([, v]) => v.type === "kv" || v.type === "generic")
    .map(([p]) => p.replace(/\/$/, ""));

  const [mount, setMount] = React.useState<string>("");
  const [path, setPath] = React.useState("app/config");
  const [auth, setAuth] = React.useState<GuideAuth>("token");

  const selected = envs.includes(mount) ? mount : envs[0] ?? "secret";
  const v2 = useKvIsV2(selected) !== false;

  const { namespace } = useNamespace();
  const addr = useIntegrationOrigin();
  const snippets = addr ? buildSnippets({ addr, mount: selected, v2, path, auth, namespace }) : [];

  const setup = `${cliEnvironment(addr ?? "", namespace)}\n\n${buildAppRoleSetup({ mount: selected, v2, path })}`;
  const envName = (m: string) => labels?.[labelKey("environment", `${m}/`)]?.label || m;

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:p-8">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <BookOpen className="size-6" /> Integration guides
          </span>
        }
        description={`Copy-paste snippets to read this secret from your own app — wired to your ${raw ? "KV engine" : "environment"}, path, and auth method.`}
        className="mb-6"
      />

      {!addr ? (
        <p>Ask your operator to configure OPENBAO_UI_API_URL for integration guides.</p>
      ) : isLoading ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : envs.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={raw ? "No KV engines yet" : "No environments yet"}
          description="Enable a KV secrets engine to get connection guides for it."
        />
      ) : (
        <>
          <div className="mb-6 flex flex-col gap-4 rounded-xl border bg-card p-4 shadow-sm">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <FieldLabel htmlFor="guide-env">{raw ? "KV engine" : "Environment"}</FieldLabel>
                <select
                  id="guide-env"
                  value={selected}
                  onChange={(e) => setMount(e.target.value)}
                  className="h-9 w-full min-w-0 rounded-md border bg-transparent px-3 text-sm shadow-xs focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  {envs.map((m) => (
                    <option key={m} value={m}>
                      {raw ? m : `${envName(m)} (${m})`}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-2">
                <FieldLabel htmlFor="guide-path">Secret path</FieldLabel>
                <Input
                  id="guide-path"
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                  className="font-mono"
                  placeholder="app/config"
                />
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <FieldLabel>Authentication</FieldLabel>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ["token", "Token"],
                    ["approle", "AppRole"],
                  ] as const
                ).map(([value, lbl]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setAuth(value)}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-sm",
                      auth === value
                        ? "border-primary bg-accent"
                        : "text-muted-foreground",
                    )}
                  >
                    {lbl}
                  </button>
                ))}
                <Badge variant="muted" className="self-center">
                  {auth === "approle"
                    ? "for services & CI"
                    : "quickest for local dev"}
                </Badge>
              </div>
            </div>
          </div>

          {auth === "approle" ? (
            <div className="mb-6 overflow-hidden rounded-xl border bg-card shadow-sm">
              <div className="flex flex-col gap-3 border-b bg-muted/40 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-sm font-semibold">1. Create the app identity</div>
                  <p className="text-xs text-muted-foreground">
                    Run once as an admin — mints an AppRole scoped to this secret. Gives you a
                    <code className="mx-1">role_id</code>+<code className="mx-1">secret_id</code>
                    your service logs in with (no human token in production).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  {raw ? null : (
                    <Button size="sm" variant="outline" onClick={() => setIssuing(true)}>
                      <Wand2 /> Create it for me
                    </Button>
                  )}
                  <CopyButton value={setup} label="Copy" />
                </div>
              </div>
              <pre className="overflow-x-auto p-4 text-xs leading-relaxed">
                <code>{setup}</code>
              </pre>
            </div>
          ) : null}

          {issuing ? (
            <IssueCredentialDialog
              initialProject={path.split("/")[0] || undefined}
              onClose={() => setIssuing(false)}
            />
          ) : null}

          {auth === "approle" ? (
            <div className="mb-2 text-sm font-semibold">2. Read the secret from your app</div>
          ) : null}

          <Tabs defaultValue="cli">
            <TabsList className="h-auto flex-wrap">
              {snippets.map((s) => (
                <TabsTrigger key={s.id} value={s.id}>
                  {s.label}
                </TabsTrigger>
              ))}
            </TabsList>
            {snippets.map((s) => (
              <TabsContent key={s.id} value={s.id}>
                <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
                  <div className="flex items-center justify-between border-b bg-muted/40 px-3 py-1.5">
                    <span className="text-xs uppercase tracking-wide text-muted-foreground">
                      {s.lang}
                    </span>
                    <CopyButton value={s.code} label="Copy" />
                  </div>
                  <pre className="overflow-x-auto p-4 text-xs leading-relaxed">
                    <code>{s.code}</code>
                  </pre>
                </div>
              </TabsContent>
            ))}
          </Tabs>
        </>
      )}
    </div>
  );
}
