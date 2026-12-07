"use client";

import { Checkbox } from "@cloudflare/kumo/components/checkbox";
import { Button as ButtonPrimitive } from "@cloudflare/kumo/primitives/button";
import * as React from "react";
import { Label } from "@cloudflare/kumo/components/label";

import { Select } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { type EnvSelector } from "@/lib/access-roles";
import { useMounts } from "@/lib/kv";
import { labelKey, useLabels } from "@/lib/labels";
import { cn } from "@/lib/utils";

type Mode = "mounts" | "folders";

const split = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

/**
 * Reusable environment-scope picker: pick specific environments (mounts) or env
 * folders within one mount. Controlled by output — it owns the sub-state and
 * reports the resolved `EnvSelector` upward via `onChange` whenever it changes.
 */
export function EnvScopePicker({
  initial,
  onChange,
  label = "Environments",
}: {
  initial?: EnvSelector;
  onChange: (env: EnvSelector) => void;
  label?: string;
}) {
  const { data: mounts } = useMounts();
  const { data: labels } = useLabels();

  const kvMounts = Object.entries(mounts ?? {})
    .filter(([, v]) => (v.type === "kv" || v.type === "generic") && v.options?.version === "2")
    .map(([p]) => p.replace(/\/$/, ""));
  const envName = (m: string) => labels?.[labelKey("environment", `${m}/`)]?.label || m;

  const [mode, setMode] = React.useState<Mode>(initial?.kind === "folders" ? "folders" : "mounts");
  const [selMounts, setSelMounts] = React.useState<string[]>(
    initial?.kind === "mounts" ? initial.mounts : [],
  );
  const [folderMount, setFolderMount] = React.useState(
    initial?.kind === "folders" ? initial.mount : "",
  );
  const [foldersText, setFoldersText] = React.useState(
    initial?.kind === "folders" ? initial.folders.join(", ") : "",
  );

  React.useEffect(() => {
    if (!folderMount && kvMounts.length) setFolderMount(kvMounts[0]);
  }, [kvMounts, folderMount]);

  const env: EnvSelector =
    mode === "mounts"
      ? { kind: "mounts", mounts: selMounts }
      : { kind: "folders", mount: folderMount, folders: split(foldersText) };

  // Report upward only when the resolved value actually changes (by content),
  // so a parent re-render doesn't loop.
  const envKey = JSON.stringify(env);
  React.useEffect(() => {
    onChange(env);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envKey]);

  return (
    <div className="flex flex-col gap-2">
      <Label>{label}</Label>
      <Segmented
        options={["mounts", "folders"]}
        labels={{ mounts: "Specific environments", folders: "Env folders in a mount" }}
        value={mode}
        onChange={(v) => setMode(v as Mode)}
      />
      {mode === "mounts" ? (
        kvMounts.length ? (
          <div className="flex flex-wrap gap-2">
            {kvMounts.map((m) => (
              <Label key={m} className={cn("flex max-w-full cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1 text-sm", selMounts.includes(m) ? "border-primary bg-accent" : "text-muted-foreground")}>
                <Checkbox aria-label={envName(m)} checked={selMounts.includes(m)} onCheckedChange={() => setSelMounts((s) => s.includes(m) ? s.filter((x) => x !== m) : [...s, m])} />
                <span className="wrap-anywhere">{envName(m)}</span>
              </Label>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">No environments yet — create one on the Secrets page first.</p>
        )
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Select aria-label="Environment mount" value={folderMount} onValueChange={(value) => setFolderMount(value)} className="w-full"
            items={kvMounts.map((m) => ({ value: m, label: envName(m) }))}
          />
          <Input aria-label="Environment folders" value={foldersText} onChange={(e) => setFoldersText(e.target.value)} className="font-mono" placeholder="dev, staging, prod" />
        </div>
      )}
    </div>
  );
}

export function Segmented({
  options,
  labels,
  value,
  onChange,
}: {
  options: string[];
  labels?: Record<string, string>;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <ButtonPrimitive
          key={o}
          type="button"
          onClick={() => onChange(o)}
          className={cn(
            "rounded-md border px-2.5 py-1 text-sm capitalize",
            value === o ? "border-primary bg-accent" : "text-muted-foreground",
          )}
        >
          {labels?.[o] ?? o}
        </ButtonPrimitive>
      ))}
    </div>
  );
}
