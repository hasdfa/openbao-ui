"use client";

import { ArrowLeft, KeyRound, Package, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { GrantAccessDialog } from "@/components/grant-access-dialog";
import { IssueCredentialDialog } from "@/components/issue-credential-dialog";
import { ColorDot, LabelEditor } from "@/components/label-editor";
import { NewProjectDialog } from "@/components/new-project-dialog";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { UNLISTED_NOTICE_ID, UnlistedEnvsNotice } from "@/components/secrets/projects-matrix";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccessRoles } from "@/lib/access-roles";
import { credWarning, useProjectCredentials } from "@/lib/project-credentials";
import { useProjects, useDeleteProject, type ProjectInfo } from "@/lib/projects";
import { labelKey, useLabels } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { secretsHref } from "@/lib/secrets-href";

export default function ProjectsPage() {
  const { projects, isLoading, kvMounts, unlisted, complete, retry, canDeleteNow } = useProjects();
  const { data: labels } = useLabels();
  const accessRoles = useAccessRoles();
  const projectCreds = useProjectCredentials();
  const remove = useDeleteProject();
  const envName = (m: string) => labels?.[labelKey("environment", `${m}/`)]?.label || m;

  const [creating, setCreating] = React.useState(false);
  const [issuing, setIssuing] = React.useState<string | null>(null);
  const [granting, setGranting] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState<string | null>(null);
  const [deleting, setDeleting] = React.useState<ProjectInfo | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  // Covers useMounts failing while label-only cards still render; with unlisted envs the notice says it.
  const showBlockedReason = !isLoading && !complete && unlisted.length === 0 && projects.length > 0;
  const blockedBy = complete ? undefined : unlisted.length ? UNLISTED_NOTICE_ID : showBlockedReason ? "delete-blocked-reason" : undefined;
  const unlistedBy = new Map(unlisted.map((u) => [u.mount, u]));

  return (
    <div className="mx-auto max-w-5xl p-8">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Package className="size-6" /> Projects
          </span>
        }
        description="Your projects — folders of secrets across environments. Issue credentials or grant access per project."
        className="mb-6"
        actions={
          <>
            <Link href="/secrets">
              <Button variant="outline" size="sm">
                <ArrowLeft /> Secrets
              </Button>
            </Link>
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus /> New project
            </Button>
          </>
        }
      />

      <UnlistedEnvsNotice
        unlisted={unlisted}
        total={kvMounts.length}
        envName={envName}
        onRetry={() => void retry()}
      />
      {showBlockedReason ? (
        <p id="delete-blocked-reason" className="mb-4 text-sm text-muted-foreground">
          Project delete is off until every environment has been listed.
        </p>
      ) : null}

      {isLoading ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <li key={i} className="rounded-xl border bg-card p-4 shadow-sm">
              <Skeleton className="mb-3 h-5 w-32" />
              <Skeleton className="h-4 w-48" />
            </li>
          ))}
        </ul>
      ) : projects.length === 0 && unlisted.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No projects yet"
          description="Projects are top-level folders inside your environments (e.g. payments/). Add one, or create a secret under a new folder."
        />
      ) : projects.length === 0 ? null : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {projects.map((a) => (
            <li
              key={a.project}
              className="flex flex-col gap-3 rounded-xl border bg-card p-4"
            >
              <div className="flex items-start gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Package className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {a.label?.color ? <ColorDot color={a.label.color} className="size-2.5 shrink-0" /> : null}
                    <span className="font-medium">{a.label?.label || a.project}</span>
                    {a.label?.label ? <Badge variant="muted" className="font-mono">{a.project}</Badge> : null}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {a.label?.description ||
                      `${a.envs.length || "no"} ${unlisted.length ? "confirmed " : ""}environment${a.envs.length === 1 ? "" : "s"}`}
                  </p>
                </div>
                <div className="flex shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-11 text-muted-foreground md:size-9"
                    title="Edit project"
                    aria-label={`Edit ${a.project}`}
                    onClick={() => setEditing(a.project)}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-11 text-muted-foreground hover:text-destructive md:size-9"
                    title="Delete project"
                    aria-label={`Delete ${a.project}`}
                    disabled={!complete}
                    aria-describedby={blockedBy}
                    onClick={() => {
                      setDeleteError(null);
                      setDeleting(a);
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {kvMounts.map((env) => {
                  const present = a.envs.includes(env.mount);
                  const miss = present ? undefined : unlistedBy.get(env.mount);
                  let suffix = present ? "" : " — missing";
                  let title: string | undefined;
                  if (miss?.denied) {
                    suffix = " — no access";
                    title = `Your token can't list ${envName(env.mount)}`;
                  } else if (miss) {
                    suffix = " — unavailable";
                    title = `Couldn't list ${envName(env.mount)}: ${miss.detail}`;
                  }
                  return (
                    <Badge key={env.mount} variant={present ? "outline" : "muted"} title={title}>
                      {envName(env.mount)}
                      {suffix}
                    </Badge>
                  );
                })}
                {kvMounts.length === 0 ? (
                  <span className="text-xs text-muted-foreground">No environments</span>
                ) : null}
              </div>

              <div className="mt-auto flex flex-wrap gap-2 border-t pt-3">
                <Button size="sm" variant="outline" onClick={() => setIssuing(a.project)}>
                  <KeyRound /> Issue credential
                </Button>
                <Button size="sm" variant="outline" onClick={() => setGranting(a.project)}>
                  <ShieldCheck /> Grant access
                </Button>
                {a.envs[0] ? (
                  <Link
                    href={secretsHref(a.envs[0], a.project)}
                    className={cn(buttonVariants({ size: "sm", variant: "ghost" }), "ml-auto")}
                  >
                    Open
                  </Link>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {creating ? <NewProjectDialog onClose={() => setCreating(false)} /> : null}
      {issuing ? (
        <IssueCredentialDialog initialProject={issuing} onClose={() => setIssuing(null)} />
      ) : null}
      {granting ? (
        <GrantAccessDialog initialProject={granting} onClose={() => setGranting(null)} />
      ) : null}
      {editing ? (
        <LabelEditor
          open
          onClose={() => setEditing(null)}
          scope="project"
          refPath={editing}
          current={labels?.[labelKey("project", editing)]}
          nativeName={editing}
        />
      ) : null}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          setDeleteError(null);
          if (!canDeleteNow()) {
            setDeleteError(
              "Environments are still loading or couldn't all be listed, so nothing was deleted. Close this dialog and try again once every environment is listed.",
            );
            return;
          }
          try {
            await remove.mutateAsync({
              project: deleting.project,
              envs: kvMounts.filter((env) => deleting.envs.includes(env.mount)),
            });
            setDeleting(null);
          } catch (err) {
            setDeleteError(err instanceof Error ? err.message : "Failed to delete project");
          }
        }}
        title="Delete project"
        description={`Permanently deletes every secret under "${deleting?.project}/" in ${
          deleting?.envs.length ? deleting.envs.map(envName).join(", ") : "no environments"
        }, then unregisters the project.`}
        confirmText={deleting?.project}
        warning={credWarning(projectCreds.data, deleting?.project)}
        confirmLabel="Delete project"
        pending={remove.isPending}
        error={deleteError}
      />
    </div>
  );
}
