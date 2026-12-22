"use client";

import { KeyRound, Lock, Package, Pencil, Plus, RotateCw, ShieldCheck, Trash2, TriangleAlert } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { ColorDot } from "@/components/label-editor";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { type ProjectInfo, type KvMount, type UnlistedEnv } from "@/lib/projects";
import { cn } from "@/lib/utils";
import { secretsHref } from "@/lib/secrets-href";

const iconBtn = "size-11 shrink-0 text-muted-foreground md:size-9";

export const UNLISTED_NOTICE_ID = "unlisted-envs-notice";

/** Environments whose root couldn't be listed: a 403 is muted, a real failure is red. */
export function UnlistedEnvsNotice({
  unlisted,
  total,
  envName,
  onRetry,
}: {
  unlisted: UnlistedEnv[];
  total: number;
  envName: (mount: string) => string;
  onRetry: () => void;
}) {
  if (unlisted.length === 0) return null;
  const failed = unlisted.some((u) => !u.denied);
  return (
    <div
      id={UNLISTED_NOTICE_ID}
      role="alert"
      className={cn(
        "mb-4 flex items-start gap-2.5 rounded-md border px-3 py-2.5 text-sm",
        failed ? "border-destructive/40 text-destructive" : "border-border bg-muted/40",
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          Couldn&apos;t list {unlisted.length} of {total} environment{total === 1 ? "" : "s"}. Projects in
          them may be missing, and project delete is off until they can be listed.
        </p>
        <ul className="mt-1.5 flex flex-col gap-1">
          {unlisted.map((u) => (
            <li
              key={u.mount}
              className={cn("flex items-start gap-1.5", u.denied && "text-muted-foreground")}
            >
              {u.denied ? (
                <Lock className="mt-0.5 size-3.5 shrink-0" />
              ) : (
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              )}
              <span className="min-w-0 break-words">
                {envName(u.mount)} — {u.denied ? "no list access" : u.detail}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={onRetry}>
        <RotateCw /> Retry
      </Button>
    </div>
  );
}

export function ProjectsMatrix({
  projects,
  kvMounts,
  unlisted,
  deleteBlocked,
  envName,
  envColor,
  onCreate,
  onEdit,
  onDelete,
  onIssue,
  onGrant,
}: {
  projects: ProjectInfo[];
  kvMounts: KvMount[];
  unlisted: UnlistedEnv[];
  deleteBlocked: boolean;
  envName: (mount: string) => string;
  envColor: (mount: string) => string | null;
  onCreate: () => void;
  onEdit: (project: string) => void;
  onDelete: (project: ProjectInfo) => void;
  onIssue: (project: string) => void;
  onGrant: (project: string) => void;
}) {
  const unlistedBy = new Map(unlisted.map((u) => [u.mount, u]));
  if (kvMounts.length === 0) {
    return (
      <EmptyState
        icon={Package}
        title="Create an environment first"
        description="Projects live as folders inside KV environments. Add production, staging, or similar, then register projects into them."
      />
    );
  }
  if (projects.length === 0) {
    // The notice above already says the inventory is incomplete; "No projects yet" would be a claim.
    if (unlisted.length > 0) return null;
    return (
      <EmptyState
        icon={Package}
        title="No projects yet"
        description="An project is a folder of secrets across environments — for example payments/ in prod and staging."
        action={
          <Button size="sm" onClick={onCreate}>
            <Plus /> New project
          </Button>
        }
      />
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/40 text-left">
            <th className="px-4 py-2.5 font-medium">Project</th>
            {/* The header is the way into an environment root — every project
                it holds, not just the one on this row. Without it the mount
                root has no affordance once the rail below is collapsed. */}
            {kvMounts.map((env) => (
              <th key={env.mount} className="px-3 py-2.5 font-medium">
                <Link
                  href={secretsHref(env.mount)}
                  title={`Browse everything in ${envName(env.mount)}`}
                  className="inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 -mx-1 transition-colors duration-150 hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <ColorDot color={envColor(env.mount)} className="size-2 shrink-0" />
                  {envName(env.mount)}
                </Link>
              </th>
            ))}
            <th className="px-3 py-2.5 font-medium">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {projects.map((project) => (
            <tr key={project.project} className="border-b last:border-0">
              <td className="px-4 py-3 align-middle">
                <div className="flex items-start gap-2">
                  <ColorDot color={project.label?.color} className="mt-1.5 size-2.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{project.label?.label || project.project}</span>
                      {project.label?.label ? (
                        <Badge variant="muted" className="font-mono">{project.project}</Badge>
                      ) : null}
                    </div>
                    {project.label?.description ? (
                      <p className="mt-0.5 max-w-xs truncate text-xs text-muted-foreground">
                        {project.label.description}
                      </p>
                    ) : null}
                  </div>
                </div>
              </td>
              {kvMounts.map((env) => {
                const present = project.envs.includes(env.mount);
                const miss = present ? undefined : unlistedBy.get(env.mount);
                return (
                  <td key={env.mount} className="px-3 py-3 align-middle">
                    {miss ? (
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 px-2 text-sm",
                          miss.denied ? "text-muted-foreground" : "text-destructive",
                        )}
                        title={
                          miss.denied
                            ? `Your token can't list ${envName(env.mount)}`
                            : `Couldn't list ${envName(env.mount)}: ${miss.detail}`
                        }
                      >
                        {miss.denied ? <Lock className="size-3.5" /> : <TriangleAlert className="size-3.5" />}
                        {miss.denied ? "No access" : "Unavailable"}
                      </span>
                    ) : present ? (
                      <Link
                        href={secretsHref(env.mount, project.project)}
                        className={buttonVariants({ size: "sm", variant: "outline" })}
                      >
                        Open
                      </Link>
                    ) : (
                      <Link
                        href={`${secretsHref(env.mount, project.project)}?folder`}
                        className={buttonVariants({ size: "sm", variant: "ghost" })}
                      >
                        <Plus /> Add
                      </Link>
                    )}
                  </td>
                );
              })}
              <td className="px-2 py-2 align-middle">
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className={iconBtn}
                    title="Issue credential"
                    aria-label={`Issue credential for ${project.project}`}
                    onClick={() => onIssue(project.project)}
                  >
                    <KeyRound />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className={iconBtn}
                    title="Grant access"
                    aria-label={`Grant access to ${project.project}`}
                    onClick={() => onGrant(project.project)}
                  >
                    <ShieldCheck />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className={iconBtn}
                    title="Edit project"
                    aria-label={`Edit ${project.project}`}
                    onClick={() => onEdit(project.project)}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className={cn(iconBtn, "hover:text-destructive")}
                    title="Delete project"
                    aria-label={`Delete ${project.project}`}
                    disabled={deleteBlocked}
                    aria-describedby={deleteBlocked && unlisted.length ? UNLISTED_NOTICE_ID : undefined}
                    onClick={() => onDelete(project)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
