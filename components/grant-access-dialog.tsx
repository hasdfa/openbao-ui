"use client";

import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";

import { EnvScopePicker, Segmented } from "@/components/env-selector";
import { PathPicker } from "@/components/path-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader, DialogCancel } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supportsListFilter, type AccessLevel } from "@/lib/access-policy";
import {
  previewPolicy,
  resolveEnvs,
  useApplyAccessRole,
  type AccessRole,
  type EnvSelector,
} from "@/lib/access-roles";
import { baoFetch, BaoError } from "@/lib/bao-client";
import { toLogin } from "@/lib/login-redirect";
import { useNamespace } from "@/lib/namespace";
import { useSealStatus, type SealStatus } from "@/lib/system";

const LEVELS: AccessLevel[] = ["viewer", "editor", "admin"];

export function GrantAccessDialog({
  initial,
  initialProject,
  initialPaths,
  onClose,
}: {
  initial?: AccessRole;
  initialProject?: string;
  initialPaths?: string[];
  onClose: () => void;
}) {
  const apply = useApplyAccessRole();
  const seal = useSealStatus();
  const { namespace } = useNamespace();
  const qc = useQueryClient();
  const listRoots = seal.data ? supportsListFilter(seal.data.version) : false;

  const [name, setName] = React.useState(initial?.name ?? initialProject ?? "");
  const [description, setDescription] = React.useState(initial?.description ?? "");
  const [level, setLevel] = React.useState<AccessLevel>(initial?.level ?? "viewer");
  const [env, setEnv] = React.useState<EnvSelector>(initial?.env ?? { kind: "mounts", mounts: [] });
  const [paths, setPaths] = React.useState<string[]>(initial?.paths ?? initialPaths ?? []);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const role: AccessRole = {
    name: name.trim(),
    description: description.trim() || undefined,
    level,
    env,
    paths,
  };

  let preview = "";
  let previewError: string | null = null;
  try {
    preview = previewPolicy(role, listRoots);
  } catch (err) {
    previewError = err instanceof Error ? err.message : "Invalid policy scope";
  }
  const targets = resolveEnvs(env);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!/^[a-zA-Z0-9_.-]+$/.test(role.name)) {
      setError("Name is required (letters, numbers, _ . -)");
      return;
    }
    if (targets.length === 0) {
      setError("Pick at least one environment");
      return;
    }
    if (paths.length === 0) {
      setError("Pick at least one secret path (or “Everything”)");
      return;
    }
    // The preview depends on the server version: confirm it fresh, never write a policy it didn't show.
    // `submitting` spans the check and the write, so a second click can't race the first.
    setSubmitting(true);
    try {
      if (targets.some((t) => t.envPath === undefined)) {
        // A direct read: the query would serve a cached version, or pause while offline.
        const fresh = await baoFetch<SealStatus | null>({ path: "sys/seal-status", namespace }).catch((err) => {
          if (err instanceof BaoError && err.status === 401) toLogin();
          return null;
        });
        if (!fresh) {
          setError("Could not read the OpenBao version; try again");
          return;
        }
        if (supportsListFilter(fresh.version) !== listRoots) {
          qc.setQueryData(["seal-status", namespace], fresh);
          setError("The policy preview changed with the server version; review it and submit again");
          return;
        }
      }
      await apply.mutateAsync({ role, listRoots });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open onClose={onClose} dismissible={!submitting} className="max-w-2xl">
      <DialogHeader
        title={initial ? "Edit access role" : "Grant access"}
        description="Creates an OpenBao policy + identity group scoped to the chosen environments and secret paths. Assign members to it below."
        onClose={onClose}
      />
      <form className="flex flex-col gap-4" onSubmit={submit}>
        {/* Locked while submitting, so the preview always shows the policy being written. */}
        <fieldset disabled={submitting} className="flex min-w-0 flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Role name">
              <Input value={name} onChange={(e) => setName(e.target.value)} className="font-mono" placeholder="payments-prod-viewer" autoFocus disabled={!!initial} />
            </Field>
            <Field label="Access level">
              <Segmented options={LEVELS} value={level} onChange={(v) => setLevel(v as AccessLevel)} />
            </Field>
          </div>

          <Field label="Description (optional)">
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this grants" />
          </Field>

          <EnvScopePicker initial={initial?.env} onChange={setEnv} />

          <PathPicker mount={targets[0]?.mount} envPath={targets[0]?.envPath} value={paths} onChange={setPaths} />
        </fieldset>

        {/* live policy preview */}
        <div className="flex flex-col gap-1">
          <Label>Generated policy</Label>
          <pre className="max-h-48 overflow-auto rounded-md border bg-muted/40 p-3 text-xs leading-relaxed">
            <code>{preview}</code>
          </pre>
        </div>

        {error || previewError ? <p className="text-sm text-destructive">{error || previewError}</p> : null}
        <div className="flex justify-end gap-2 border-t pt-4">
          <DialogCancel onClose={onClose} disabled={submitting} />
          <Button type="submit" disabled={submitting || !!previewError}>
            {submitting ? "Applying…" : initial ? "Save & re-sync" : "Grant access"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col gap-2">
      <Label>{label}</Label>
      {children}
    </div>
  );
}
