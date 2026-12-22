"use client";

import { onlineManager, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import * as React from "react";

import { API_BASE } from "@/lib/base-path";
import { deleteCredentialResources, type ProjectCredential } from "@/lib/project-credentials";
import { baoFetch, BaoError } from "@/lib/bao-client";
import { useMounts, type UiMount } from "@/lib/kv";
import { labelKey, useClearLabel, useLabels, useSetLabel, type Label } from "@/lib/labels";
import { useNamespace } from "@/lib/namespace";

export type ProjectInfo = {
  project: string; // folder name, e.g. "payments"
  label?: Label; // project-scope label (friendly name / color / owner)
  envs: string[]; // KV mounts the project folder exists in
};

export type KvMount = { mount: string; v2: boolean; accessor?: string };

export type UnlistedEnv = { mount: string; denied: boolean; detail: string };

function kvMountsOf(mounts: Record<string, UiMount> | undefined): KvMount[] {
  return Object.entries(mounts ?? {})
    .filter(([, v]) => v.type === "kv" || v.type === "generic")
    .map(([p, v]) => ({
      mount: p.replace(/\/$/, ""),
      v2: v.options?.version === "2",
      accessor: v.accessor,
    }));
}

// The accessor changes when a mount is replaced at the same path, so a stale listing never matches it.
function foldersKey(namespace: string, kvMounts: KvMount[]) {
  return [
    "project-folders",
    namespace,
    kvMounts.map((m) => `${m.mount}:${m.v2 ? 2 : 1}:${m.accessor ?? ""}`).join(","),
  ];
}

type Discovery = { byProject: Map<string, string[]>; unlisted: UnlistedEnv[] };

/** List every KV mount root. 404 is an empty mount, 401 is rethrown, any other failure is reported in `unlisted`. */
export async function discoverProjects(kvMounts: KvMount[], namespace: string): Promise<Discovery> {
  const byProject = new Map<string, string[]>();
  const unlisted: UnlistedEnv[] = [];
  await Promise.all(
    kvMounts.map(async ({ mount, v2 }) => {
      let keys: string[];
      try {
        const res = await baoFetch<{ data: { keys: string[] } }>({
          path: v2 ? `${mount}/metadata` : `${mount}`,
          namespace,
          list: true,
        });
        keys = res.data?.keys ?? [];
      } catch (err) {
        if (err instanceof BaoError && err.status === 404) return;
        if (err instanceof BaoError && err.status === 401) throw err;
        if (err instanceof BaoError && err.status === 403) {
          unlisted.push({ mount, denied: true, detail: err.errors.join(", ") });
        } else {
          unlisted.push({ mount, denied: false, detail: err instanceof Error ? err.message : "List failed" });
        }
        return;
      }
      for (const k of keys) {
        if (!k.endsWith("/")) continue;
        const project = k.replace(/\/$/, "");
        const envs = byProject.get(project);
        if (envs) envs.push(mount);
        else byProject.set(project, [mount]);
      }
    }),
  );
  unlisted.sort((a, b) => a.mount.localeCompare(b.mount));
  return { byProject, unlisted };
}

/** Reads the cache, not the last render: true only when mounts and discovery are settled, successful and complete. */
export function projectsDeletable(qc: QueryClient, namespace: string): boolean {
  // Offline, the mutation would pause and run on reconnect before discovery refetches.
  if (!onlineManager.isOnline()) return false;
  const mounts = qc.getQueryState<Record<string, UiMount>>(["mounts", namespace]);
  if (mounts?.status !== "success" || mounts.fetchStatus !== "idle") return false;
  const d = qc.getQueryState<Discovery>(foldersKey(namespace, kvMountsOf(mounts.data)));
  return d?.status === "success" && d.fetchStatus === "idle" && d.data?.unlisted.length === 0;
}

/**
 * Projects are top-level folders inside KV environments. This discovers them across
 * every KV mount and merges any `project`-scope labels (friendly name,
 * color, owner) — including label-only projects that have no secrets yet.
 */
export function useProjects() {
  const qc = useQueryClient();
  const { namespace } = useNamespace();
  const mountsQuery = useMounts();
  const mounts = mountsQuery.data;
  const { data: labels } = useLabels();
  const kvMounts = kvMountsOf(mounts);

  const discovery = useQuery({
    queryKey: foldersKey(namespace, kvMounts),
    enabled: !!mounts,
    queryFn: () => discoverProjects(kvMounts, namespace),
  });

  const projects = React.useMemo<ProjectInfo[]>(() => {
    const map = new Map<string, ProjectInfo>();
    for (const [project, envs] of discovery.data?.byProject ?? []) {
      map.set(project, {
        project,
        label: labels?.[labelKey("project", project)],
        envs: envs.slice().sort(),
      });
    }
    for (const l of Object.values(labels ?? {})) {
      if (l.scope === "project" && !map.has(l.ref)) {
        map.set(l.ref, { project: l.ref, label: l, envs: [] });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.project.localeCompare(b.project));
  }, [discovery.data, labels]);

  const unlisted = discovery.data?.unlisted ?? [];
  return {
    projects,
    // Pending counts as loading even while paused offline; a failed mounts query with no data does not.
    isLoading: mountsQuery.isPending || (!!mounts && discovery.isPending),
    kvMounts,
    unlisted,
    complete: mountsQuery.isSuccess && discovery.isSuccess && unlisted.length === 0,
    retry: discovery.refetch,
    canDeleteNow: () => projectsDeletable(qc, namespace),
  };
}

/** Register a project by writing its label. Its folder appears in an environment
 *  with the first secret saved there; nothing is written to KV up front. */
export function useCreateProject() {
  const qc = useQueryClient();
  const { namespace } = useNamespace();
  const setLabel = useSetLabel();
  return useMutation({
    meta: { success: "Project created", silentError: true },
    mutationFn: async (vars: {
      project: string;
      label?: string;
      color?: string;
      description?: string;
    }) => {
      if (!vars.project || vars.project === "." || vars.project === "..") {
        throw new Error("Invalid project name");
      }
      await setLabel.mutateAsync({
        scope: "project",
        ref: vars.project,
        label: vars.label,
        color: vars.color,
        description: vars.description,
      });
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["project-folders", namespace] });
      qc.invalidateQueries({ queryKey: ["kv-list", namespace] });
    },
  });
}

function folderPath(env: KvMount, path: string) {
  return env.v2 ? `${env.mount}/metadata/${path}` : `${env.mount}/${path}`;
}

/** Recursively list secret paths under a project folder in one environment. */
export async function listProjectSecretPaths(
  project: string,
  env: KvMount,
  namespace: string,
): Promise<string[]> {
  async function walk(path: string): Promise<string[]> {
    let keys: string[] = [];
    try {
      const res = await baoFetch<{ data: { keys: string[] } }>({
        path: folderPath(env, path),
        namespace,
        list: true,
      });
      keys = res.data?.keys ?? [];
    } catch (err) {
      if (err instanceof BaoError && err.status === 404) return [];
      throw err;
    }
    const out: string[] = [];
    for (const key of keys) {
      const child = `${path}/${key.replace(/\/$/, "")}`;
      if (key.endsWith("/")) out.push(...await walk(child));
      else out.push(child);
    }
    return out;
  }
  return walk(project);
}

/** Delete every secret under the project folder in the given environments. */
export async function deleteProjectTrees(
  project: string,
  envs: KvMount[],
  namespace: string,
): Promise<void> {
  for (const env of envs) {
    const paths = await listProjectSecretPaths(project, env, namespace);
    for (const path of paths) {
      try {
        await baoFetch({
          path: env.v2 ? `${env.mount}/metadata/${path}` : `${env.mount}/${path}`,
          method: "DELETE",
          namespace,
        });
      } catch (err) {
        if (err instanceof BaoError && err.status === 404) continue;
        const reason = err instanceof Error ? err.message : "Delete failed";
        throw new Error(`Could not delete ${path} in ${env.mount}: ${reason}. Secrets in earlier environments may already be gone.`);
      }
    }
  }
}

/** Remove the project's secrets from its environments, then drop its presentation label. */
export function useDeleteProject() {
  const qc = useQueryClient();
  const { namespace } = useNamespace();
  const clearLabel = useClearLabel();
  return useMutation({
    meta: { success: "Project deleted", silentError: true },
    mutationFn: async (vars: { project: string; envs: KvMount[] }) => {
      const credRes = await fetch(`${API_BASE}/project-credentials`, {
        headers: { "x-vault-namespace": namespace },
      });
      if (!credRes.ok) {
        throw new Error("Could not list project credentials; the project was not deleted.");
      }
      const data = (await credRes.json()) as { creds?: ProjectCredential[] };
      const mine = (data.creds ?? []).filter((c) => c.project === vars.project);
      for (const cred of mine) {
        await deleteCredentialResources(cred, namespace);
      }
      if (mine.length) {
        const keep = (data.creds ?? []).filter((c) => c.project !== vars.project);
        const save = await fetch(`${API_BASE}/project-credentials`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            "x-vault-namespace": namespace,
          },
          body: JSON.stringify({ creds: keep }),
        });
        if (!save.ok) {
          throw new Error("Could not revoke credentials; the project was not deleted.");
        }
      }
      await deleteProjectTrees(vars.project, vars.envs, namespace);
      await clearLabel.mutateAsync({ scope: "project", ref: vars.project });
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["project-folders", namespace] });
      qc.invalidateQueries({ queryKey: ["kv-list", namespace] });
      qc.invalidateQueries({ queryKey: ["project-credentials", namespace] });
      qc.invalidateQueries({ queryKey: ["policies", namespace] });
    },
  });
}
