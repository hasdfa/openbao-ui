"use client";

import { GitCompare, Network, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { NewEnvironmentDialog } from "@/components/new-environment-dialog";
import { PageHeader } from "@/components/page-header";
import { SUPPORTED, destinationFor, engineMeta, engineType, isKv } from "@/components/secrets/engines";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { allows, usePathCaps } from "@/lib/acl";
import { useDisableSecretEngine, useMounts } from "@/lib/kv";
import { useClearLabel } from "@/lib/labels";

/** Raw mode: every mount by its real path, with no project or environment reading of it. */
export function RawEngines() {
  const { data: mounts, isLoading, isError } = useMounts();
  const disable = useDisableSecretEngine();
  const clearLabel = useClearLabel();
  const [enabling, setEnabling] = React.useState(false);
  const [disabling, setDisabling] = React.useState<string | null>(null);
  const [disableError, setDisableError] = React.useState<string | null>(null);

  const engines = Object.entries(mounts ?? {}).sort(([a], [b]) => a.localeCompare(b));
  // Disabling needs delete on that mount's own path, which a scoped policy may grant or withhold.
  const mountPath = (path: string) => `sys/mounts/${path.replace(/\/$/, "")}`;
  const mountCaps = usePathCaps(engines.filter(([, info]) => isKv(info.type)).map(([path]) => mountPath(path)));
  const disablingName = disabling?.replace(/\/$/, "");

  async function confirmDisable() {
    if (!disablingName) return;
    setDisableError(null);
    try {
      await disable.mutateAsync(disablingName);
      // A label left from managed mode would name a new mount enabled at this path.
      await clearLabel.mutateAsync({ scope: "environment", ref: `${disablingName}/` }).catch(() => {});
      setDisabling(null);
    } catch (err) {
      setDisableError(err instanceof Error ? err.message : "Failed to disable");
    }
  }

  return (
    <div className="mx-auto max-w-6xl p-4 md:p-8">
      <PageHeader
        title="Secrets"
        description="Every secrets engine this token can see, by its mount path."
        className="mb-8"
        actions={
          <>
            <Link href="/secrets/structure" className={buttonVariants({ variant: "ghost", size: "sm" })}>
              <Network /> Structure
            </Link>
            <Link href="/secrets/compare" className={buttonVariants({ variant: "ghost", size: "sm" })}>
              <GitCompare /> Compare
            </Link>
            {/* Always offered: no ACL summary tells whether some mount path is allowed
                (prefix and + rules, child namespaces). OpenBao answers for the path entered. */}
            <Button size="sm" onClick={() => setEnabling(true)}>
              <Plus /> Enable KV engine
            </Button>
          </>
        }
      />

      {isLoading ? (
        <Skeleton className="h-36 w-full rounded-xl" />
      ) : isError ? (
        <p className="text-sm text-destructive">
          Could not load mounts. Check your token&apos;s permissions.
        </p>
      ) : engines.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-6 text-sm text-muted-foreground">
          No secrets engines are visible to this token.
        </p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card shadow-sm">
          {engines.map(([path, info]) => {
            const name = path.replace(/\/$/, "");
            const type = engineType(info.type);
            const supported = SUPPORTED.has(type);
            const { icon: Icon, blurb } = engineMeta(type);
            const row = (
              <div className="flex items-center gap-3 px-3 py-2.5">
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-medium">{path}</span>
                    <Badge variant="muted">
                      {info.type}
                      {info.options?.version ? ` v${info.options.version}` : ""}
                    </Badge>
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {info.description || blurb}
                    {!supported ? " · UI coming soon" : ""}
                  </p>
                </div>
              </div>
            );
            return (
              <li key={path} className="flex items-center gap-1 p-1">
                {supported ? (
                  <Link
                    href={destinationFor(type, name)}
                    className="min-w-0 flex-1 rounded-lg transition-colors duration-150 hover:bg-accent"
                  >
                    {row}
                  </Link>
                ) : (
                  <div className="min-w-0 flex-1 opacity-60">{row}</div>
                )}
                {/* Same reach as managed mode: only KV engines can be disabled from here. */}
                {isKv(info.type) && mountCaps.isSuccess && allows(mountCaps.data[mountPath(path)], ["delete"]) ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-11 shrink-0 text-muted-foreground hover:text-destructive md:size-9"
                    title="Disable engine"
                    aria-label={`Disable ${path}`}
                    onClick={() => {
                      setDisableError(null);
                      setDisabling(path);
                    }}
                  >
                    <Trash2 />
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {enabling ? <NewEnvironmentDialog onClose={() => setEnabling(false)} /> : null}

      <ConfirmDialog
        open={!!disabling}
        onClose={() => setDisabling(null)}
        onConfirm={confirmDisable}
        title="Disable secrets engine"
        description={`This permanently deletes the "${disablingName}" engine and ALL secrets stored in it. This cannot be undone.`}
        confirmText={disablingName}
        confirmLabel="Disable engine"
        pending={disable.isPending || clearLabel.isPending}
        error={disableError}
      />
    </div>
  );
}
