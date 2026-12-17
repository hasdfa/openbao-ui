"use client";

import * as React from "react";

import { ColorPicker, LABEL_COLORS } from "@/components/label-editor";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader, DialogCancel } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label as FieldLabel } from "@/components/ui/label";
import { allows, usePathCaps } from "@/lib/acl";
import { useEnableSecretEngine } from "@/lib/kv";
import { useSetLabel } from "@/lib/labels";
import { useTransport } from "@/lib/transport-context";

const stripSlash = (s: string) => s.replace(/^\/+|\/+$/g, "");

function invalidMount(mount: string, raw: boolean): string | null {
  const segment = /^[a-zA-Z0-9._-]+$/;
  const parts = mount.split("/");
  if (!raw) {
    if (!segment.test(mount)) return "Name is required (letters, numbers, _ . - — no slashes)";
  } else if (!parts.every((s) => segment.test(s) && s !== "." && s !== "..")) {
    return "Mount path is required (letters, numbers, _ . - in each segment)";
  } else if (parts.length > 1 && parts.at(-1) === "tune") {
    // OpenBao routes <mount>/tune to that mount's tuning endpoint, which would retune a live engine.
    return "A nested mount path cannot end in /tune";
  }
  return null;
}

/**
 * Create an environment in one step: enable a KV v2 mount, then (optionally)
 * write its presentation label — friendly name, color — so it shows up nicely.
 * Raw mode only enables the mount: no label, and no environment wording.
 */
export function NewEnvironmentDialog({ onClose }: { onClose: () => void }) {
  const enable = useEnableSecretEngine();
  const setLabel = useSetLabel();
  const { raw } = useTransport();

  const [path, setPath] = React.useState("");
  const [label, setLabelText] = React.useState("");
  const [color, setColor] = React.useState<string>(LABEL_COLORS[1]);
  const [description, setDescription] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  // The mount this dialog created whose label write failed: a retry must not POST the mount again.
  const [created, setCreated] = React.useState<string | null>(null);
  const inFlight = React.useRef(false);

  const mount = stripSlash(path);
  const pending = enable.isPending || setLabel.isPending;
  const submitLabel = created ? "Save display settings" : raw ? "Enable engine" : "Create environment";
  const busyLabel = created ? "Saving…" : raw ? "Enabling…" : "Creating…";

  // Ask OpenBao whether the token may enable the typed path, once typing pauses.
  const [checked, setChecked] = React.useState("");
  React.useEffect(() => {
    const t = setTimeout(() => setChecked(invalidMount(mount, raw) ? "" : mount), 400);
    return () => clearTimeout(t);
  }, [mount, raw]);
  const capPath = checked && created === null ? `sys/mounts/${checked}` : "";
  const caps = usePathCaps(capPath ? [capPath] : []);
  const answer = caps.data?.[capPath];
  // Block only on a settled answer for the current path; loading, refetching and errors fail open.
  const denied =
    !!capPath &&
    checked === mount &&
    caps.isSuccess &&
    caps.fetchStatus === "idle" &&
    !!answer?.length &&
    !allows(answer, ["update"]);
  // A valid path whose answer has not landed yet: tests and assistive tech wait on this.
  const checking =
    created === null && !invalidMount(mount, raw) && (checked !== mount || caps.fetchStatus === "fetching");
  const deniedId = React.useId();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    if (denied) return;
    setError(null);
    const target = created ?? mount;
    inFlight.current = true;
    try {
      if (created === null) {
        const invalid = invalidMount(mount, raw);
        if (invalid) {
          setError(invalid);
          return;
        }
        try {
          await enable.mutateAsync({ path: mount, description: description.trim() });
        } catch (err) {
          setError(err instanceof Error ? err.message : raw ? "Failed to enable the engine" : "Failed to create environment");
          return;
        }
      }
      const hasLabel = label.trim() || description.trim();
      // Only write a label if the operator gave it presentation metadata. An empty retry clears
      // any row a first attempt with a lost response may have committed.
      if (!raw && (hasLabel || created !== null)) {
        try {
          await setLabel.mutateAsync(
            hasLabel
              ? {
                  scope: "environment",
                  ref: `${target}/`,
                  label: label.trim() || undefined,
                  color,
                  description: description.trim() || undefined,
                }
              : { scope: "environment", ref: `${target}/` },
          );
        } catch (err) {
          setCreated(target);
          const msg = err instanceof Error ? err.message : "request failed";
          setError(
            `Environment ${target}/ was created. We couldn't confirm its display settings were saved: ${msg}. Save again, or close this dialog.`,
          );
          return;
        }
      }
      onClose();
    } finally {
      inFlight.current = false;
    }
  }

  return (
    <Dialog open onClose={onClose} dismissible={!pending}>
      <DialogHeader
        title={raw ? "Enable KV engine" : "New environment"}
        description={
          raw
            ? "Enables a KV v2 secrets engine at this mount path."
            : "Enables a KV v2 secrets engine. Projects live as folders inside it (e.g. payments, billing)."
        }
        onClose={onClose}
      />
      <form className="flex flex-col gap-4" onSubmit={submit} aria-busy={checking || pending}>
        <Field label={raw ? "Mount path" : "Name (mount path)"}>
          <Input
            value={path}
            onChange={(e) => setPath(e.target.value)}
            className="font-mono"
            placeholder={raw ? "secret" : "prod"}
            autoFocus
            disabled={!raw && (pending || created !== null)}
            aria-describedby={deniedId}
          />
          {/* Always mounted (empty cancels the gap) so screen readers announce the reason. */}
          <p id={deniedId} role="status" className="text-sm text-destructive empty:-mt-2">
            {denied ? (
              <>
                {raw ? "This token is not allowed to enable an engine at " : "This token is not allowed to create an environment named "}
                <span className="font-mono wrap-anywhere">{raw ? `${mount}/` : mount}</span>.
              </>
            ) : null}
          </p>
        </Field>

        {raw ? null : (
          <Field label="Display name (optional)">
            <Input value={label} onChange={(e) => setLabelText(e.target.value)} placeholder="Production" />
          </Field>
        )}

        <Field label="Description (optional)">
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={raw ? "What this engine holds" : "What this environment holds"} />
        </Field>

        {raw ? null : (
          <div className="flex flex-col gap-2">
            <FieldLabel>Color</FieldLabel>
            <ColorPicker value={color} onChange={setColor} />
          </div>
        )}

        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div className="flex justify-end gap-2 border-t pt-4">
          <DialogCancel onClose={onClose} disabled={pending}>
            {created ? "Close" : undefined}
          </DialogCancel>
          <Button type="submit" disabled={pending || denied}>
            {pending ? busyLabel : submitLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col gap-2">
      <FieldLabel>{label}</FieldLabel>
      {children}
    </div>
  );
}
