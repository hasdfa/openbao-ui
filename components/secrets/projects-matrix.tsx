"use client";

import { LayerCard } from "@cloudflare/kumo/components/layer-card";
import { Table } from "@cloudflare/kumo/components/table";
import { KeyRound, Package, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { ColorDot } from "@/components/label-editor";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { type ProjectInfo, type KvMount } from "@/lib/projects";
import { cn } from "@/lib/utils";
import { secretsHref } from "@/lib/secrets-href";

const iconBtn = "size-11 shrink-0 text-muted-foreground md:size-9";

export function ProjectsMatrix({
  projects,
  kvMounts,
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
  envName: (mount: string) => string;
  envColor: (mount: string) => string | null;
  onCreate: () => void;
  onEdit: (project: string) => void;
  onDelete: (project: ProjectInfo) => void;
  onIssue: (project: string) => void;
  onGrant: (project: string) => void;
}) {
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
    <LayerCard className="overflow-x-auto rounded-xl">
      <Table className="min-w-full text-sm">
        <Table.Header>
          <Table.Row className="border-b bg-muted/40 text-left">
            <Table.Head className="px-4 py-2.5 font-medium">Project</Table.Head>
            {/* The header is the way into an environment root — every project
                it holds, not just the one on this row. Without it the mount
                root has no affordance once the rail below is collapsed. */}
            {kvMounts.map((env) => (
              <Table.Head key={env.mount} className="px-3 py-2.5 font-medium">
                <Link
                  href={secretsHref(env.mount)}
                  title={`Browse everything in ${envName(env.mount)}`}
                  className="inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 -mx-1 transition-colors duration-150 hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <ColorDot color={envColor(env.mount)} className="size-2 shrink-0" />
                  {envName(env.mount)}
                </Link>
              </Table.Head>
            ))}
            <Table.Head className="px-3 py-2.5 font-medium">
              <span className="sr-only">Actions</span>
            </Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {projects.map((project) => (
            <Table.Row key={project.project} className="border-b last:border-0">
              <Table.Cell className="px-4 py-3 align-middle">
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
              </Table.Cell>
              {kvMounts.map((env) => {
                const present = project.envs.includes(env.mount);
                return (
                  <Table.Cell key={env.mount} className="px-3 py-3 align-middle">
                    {present ? (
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
                  </Table.Cell>
                );
              })}
              <Table.Cell className="px-2 py-2 align-middle">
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
                    onClick={() => onDelete(project)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table>
    </LayerCard>
  );
}
