"use client";

import * as React from "react";
import { Label as FieldLabel } from "@cloudflare/kumo/components/label";

import { ColorPicker } from "@/components/label-editor";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader, DialogCancel } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useCreateProject } from "@/lib/projects";

/** Register a project (a `project` label). Secrets are added per environment afterwards. */
export function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const create = useCreateProject();

  const [project, setProject] = React.useState("");
  const [label, setLabel] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [color, setColor] = React.useState("blue");
  const [error, setError] = React.useState<string | null>(null);

  const cleanProject = project.trim();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(cleanProject) || cleanProject === "." || cleanProject === "..") {
      setError("Project name is required (letters, numbers, _ . -)");
      return;
    }
    try {
      await create.mutateAsync({
        project: cleanProject,
        label: label.trim() || undefined,
        description: description.trim() || undefined,
        color,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create project");
    }
  }

  return (
    <Dialog open onClose={onClose}>
      <DialogHeader
        title="New project"
        description="A project is a folder of secrets inside your environments (e.g. payments/). Add its first secret in any environment once it is created."
        onClose={onClose}
      />
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Project name (folder)">
            <Input value={project} onChange={(e) => setProject(e.target.value)} className="font-mono" placeholder="payments" autoFocus />
          </Field>
          <Field label="Display name (optional)">
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Payments service" />
          </Field>
        </div>

        <Field label="Description / owner (optional)">
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Owned by the payments team" />
        </Field>

        <div className="flex flex-col gap-2">
          <FieldLabel>Color</FieldLabel>
          <ColorPicker value={color} onChange={setColor} />
        </div>

        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div className="flex justify-end gap-2 border-t pt-4">
          <DialogCancel onClose={onClose} />
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? "Creating…" : "Create project"}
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
