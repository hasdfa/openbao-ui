"use client";

import { ChevronLeft, GitCompare, Plus } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import * as React from "react";

import {
  KvScopeBar,
  type ProjectOption,
  type EnvOption,
  type EnvPresence,
} from "@/components/kv/kv-scope";
import {
  KvTable,
  useNarrowViewport,
  type CrossEnv,
  type Sort,
  type ValueColumn,
} from "@/components/kv/kv-table";
import { SecretDetail } from "@/components/kv/secret-detail";
import {
  EditorHandle,
  KvKeyValueEditor,
} from "@/components/kv/kv-fields";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { buttonVariants, Button } from "@/components/ui/button";
import { Dialog, DialogCancel, DialogHeader } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { BaoError, baoFetch } from "@/lib/bao-client";
import {
  KV_FOLDER_VALUES_LIMIT,
  useKvBulkDelete,
  useKvFolderValues,
  useKvIsV2,
  useKvList,
  useKvListAcross,
  useKvRowMeta,
  useMounts,
} from "@/lib/kv";
import { labelKey, useLabels } from "@/lib/labels";
import { useNamespace } from "@/lib/namespace";
import { cn } from "@/lib/utils";
import { secretsHref } from "@/lib/secrets-href";
import { allows, usePathCaps } from "@/lib/acl";
import { useTransport } from "@/lib/transport-context";
import { useUnsavedGuard } from "@/lib/unsaved";

const join = (...parts: string[]) =>
  parts.filter(Boolean).join("/").replace(/\/+/g, "/");

// The browsed environment plus this many beside it is what a desktop fits.
const MAX_SIDE_ENVS = 3;

/** What another environment's listing of this folder can vouch for. */
function listingOf(there: CrossEnv[string] | undefined): ValueColumn["listing"] {
  if (!there || there.loading) return "loading";
  // Only a listing that answered can say a secret is absent.
  if (!there.reachable) return there.denied ? "denied" : "failed";
  const secrets = [...there.keys].filter((k) => !k.endsWith("/")).length;
  return secrets > KV_FOLDER_VALUES_LIMIT ? "too-many" : "ok";
}

/**
 * A raw-mode `?secret=` without empty segments: `/a//b/` is `a/b`, `/` is none.
 * One with a `.` or `..` segment is none too: fetch would resolve it to another path.
 */
const plainPath = (p: string | null) => {
  const segs = p?.split("/").filter(Boolean) ?? [];
  return segs.length && !segs.some((s) => s === "." || s === "..") ? segs.join("/") : null;
};

export function KvBrowser({
  mount,
  segments,
}: {
  mount: string;
  segments: string[];
}) {
  const { namespace } = useNamespace();
  const { raw } = useTransport();
  const router = useRouter();
  const searchParams = useSearchParams();
  // Only on a confirmed mount: a failed lookup splits the URL at the wrong place,
  // so a raw `?secret=` there could list and write in a sibling engine.
  const known = !!useMounts().data?.[`${mount}/`];
  const open = raw && known ? plainPath(searchParams.get("secret")) : null;
  // Raw mode lists the open secret's own folder, so the breadcrumb, the list and
  // New secret always name the same place (a shared link, a nested create).
  const folderSegs = open ? open.split("/").slice(0, -1) : segments;
  const moveTo =
    open && folderSegs.join("/") !== segments.join("/")
      ? `${secretsHref(mount, ...folderSegs)}?${new URLSearchParams({ secret: open })}`
      : null;
  // Only the address bar follows; the right folder is already listed. Runs once per
  // target, so a path Next omits from params (`__PAGE__`) cannot loop.
  React.useEffect(() => {
    if (moveTo) router.replace(moveTo);
  }, [moveTo, router]);
  return (
    <ScopedKvBrowser
      key={`${namespace}:${mount}:${folderSegs.join("/")}`}
      namespace={namespace}
      mount={mount}
      segments={folderSegs}
      rawOpen={raw && known ? open : undefined}
    />
  );
}

function ScopedKvBrowser({
  namespace,
  mount,
  segments,
  rawOpen,
}: {
  namespace: string;
  mount: string;
  segments: string[];
  /** Raw mode on a confirmed mount: the normalized `?secret=`. Undefined otherwise,
   *  where `?secret=` works as in managed mode (a mount missing from the list too). */
  rawOpen?: string | null;
}) {
  const fullPath = segments.join("/");
  const { raw } = useTransport();
  const qc = useQueryClient();

  // The URL path is normally a folder. But a deep link (or pasted URL) can point
  // straight at a secret (leaf), where listing it as a folder 404s. Detect that
  // and fall back to listing the parent folder with the leaf auto-selected, so
  // deep links to a secret "just work" instead of showing an error.
  const probe = useKvList(mount, fullPath);
  const searchParams = useSearchParams();
  const plain = rawOpen !== undefined;
  const open = plain ? rawOpen : searchParams.get("secret");
  // `?folder` (e.g. "Add" for a project) means the folder even when a secret has its name.
  // So does a raw `?secret=`: the path is its parent folder, whatever else exists there.
  const asFolder = searchParams.has("folder") || (plain && rawOpen !== null);
  const looksLikeLeaf =
    !asFolder &&
    segments.length > 0 &&
    probe.isError &&
    probe.error instanceof BaoError &&
    probe.error.status === 404;

  const listSegs = looksLikeLeaf ? segments.slice(0, -1) : segments;
  const lastSeg = segments[segments.length - 1];

  // Same query key as `probe` when this isn't a leaf, so there's no extra fetch.
  const list = useKvList(mount, listSegs.join("/"));
  // OpenBao answers LIST with 404 when nothing is there: an empty folder, not an error.
  const listEmpty = list.error instanceof BaoError && list.error.status === 404;
  // No secret by that name either: an empty folder, e.g. a project with nothing
  // in this environment yet, shown ready for its first secret.
  const missing = looksLikeLeaf && (list.isSuccess ? !list.data.includes(lastSeg) : listEmpty);
  const folderSegs = missing ? segments : listSegs;
  const folder = folderSegs.join("/");
  const leafName = looksLikeLeaf && !missing ? lastSeg : null;
  // The open secret lives in the URL (?secret=), so it can be shared and Back
  // closes it. History API, not a route change: the folder listing must not
  // reload on every click. A path-style deep link to a leaf still auto-selects.
  const [autoLeaf, setAutoLeaf] = React.useState<string | null>(null);
  const selected = open ?? autoLeaf;
  const setSelected = React.useCallback((p: string | null) => {
    setAutoLeaf(null);
    const url = new URL(window.location.href);
    if (p) url.searchParams.set("secret", p);
    else url.searchParams.delete("secret");
    window.history.pushState(null, "", url);
  }, []);
  // Switching secrets remounts the detail; an open edit must not vanish silently.
  const guard = useUnsavedGuard();
  const [creating, setCreating] = React.useState(false);
  const [filter, setFilter] = React.useState("");
  const [sort, setSort] = React.useState<Sort>("name");
  const [deleting, setDeleting] = React.useState<string[] | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);

  // Auto-select a deep-linked leaf, but only once the parent listing confirms it
  // really is a secret there (otherwise just show the folder — no false select).
  React.useEffect(() => {
    if (leafName && (list.data ?? []).includes(leafName)) {
      setAutoLeaf(join(folder, leafName));
    }
  }, [leafName, folder, list.data]);

  const isV2 = useKvIsV2(mount) !== false;

  // Probe a placeholder key in this folder: a policy granting `folder/*` covers it.
  const capProbe = join(folder, "__ui_probe__");
  const createPath = isV2 ? `${mount}/data/${capProbe}` : `${mount}/${capProbe}`;
  const deletePath = isV2 ? `${mount}/metadata/${capProbe}` : `${mount}/${capProbe}`;
  const folderCaps = usePathCaps([createPath, deletePath]);
  const canCreate = !folderCaps.data || allows(folderCaps.data[createPath], ["create"]);
  const canDelete = !folderCaps.data || allows(folderCaps.data[deletePath], ["delete"]);
  const mounts = useMounts();
  const { data: labels } = useLabels();

  // Raw mode reads no other mount as an environment: no strip, side-by-side or compare.
  const envs = React.useMemo<EnvOption[]>(
    () =>
      raw ? [] : Object.entries(mounts.data ?? {})
        .filter(([, v]) => v.type === "kv" || v.type === "generic")
        .map(([p, v]) => {
          const m = p.replace(/\/$/, "");
          const lbl = labels?.[labelKey("environment", p)];
          return {
            mount: m,
            v2: v.options?.version === "2",
            name: lbl?.label || m,
            labeled: !!lbl?.label,
            color: lbl?.color ?? null,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    [raw, mounts.data, labels],
  );
  const otherEnvs = React.useMemo(
    () => envs.filter((e) => e.mount !== mount),
    [envs, mount],
  );

  // One listing per other environment answers both "does this folder exist
  // there" and, per row, "does this exact key exist there".
  const across: CrossEnv = useKvListAcross(otherEnvs, folder);

  // Projects are the folders at the mount root; at the root this is the same
  // query. Deliberately scoped to this environment rather than useProjects():
  // listing every mount to surface projects absent from here would cost one
  // LIST per environment for a switcher most people use within one env.
  // Raw mode has no projects; the folder's own query key adds no request.
  const rootList = useKvList(mount, raw ? listSegs.join("/") : "");
  const projects = React.useMemo<ProjectOption[]>(
    () =>
      raw ? [] : (rootList.data ?? [])
        .filter((k) => k.endsWith("/"))
        .map((k) => {
          const project = k.replace(/\/$/, "");
          const lbl = labels?.[labelKey("project", project)];
          return {
            project,
            name: lbl?.label || project,
            labeled: !!lbl?.label,
            color: lbl?.color ?? null,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    [raw, rootList.data, labels],
  );

  const keys = React.useMemo(() => (missing ? [] : list.data ?? []), [missing, list.data]);
  const secretPaths = React.useMemo(
    () => keys.filter((k) => !k.endsWith("/")).map((k) => join(folder, k)),
    [keys, folder],
  );
  const rowMeta = useKvRowMeta(mount, secretPaths, isV2 && list.isSuccess);

  // Environments shown beside this one live in the URL (?with=), like the open
  // secret, so a side-by-side view can be shared and survives a reload.
  const withParam = searchParams.get("with") ?? "";
  const sideEnvs = React.useMemo(
    () =>
      withParam
        .split(",")
        .map((m) => otherEnvs.find((e) => e.mount === m))
        .filter((e): e is EnvOption => !!e)
        .slice(0, MAX_SIDE_ENVS),
    [withParam, otherEnvs],
  );
  const toggleSide = React.useCallback(
    (m: string) => {
      const now = sideEnvs.map((e) => e.mount);
      const next = now.includes(m) ? now.filter((x) => x !== m) : [...now, m];
      const url = new URL(window.location.href);
      if (next.length) url.searchParams.set("with", next.join(","));
      else url.searchParams.delete("with");
      window.history.replaceState(null, "", url);
    },
    [sideEnvs],
  );

  // Moving to another environment keeps the same set on screen: the one you
  // came from takes the place of the one you went to.
  const queryFor = (target: string) => {
    if (sideEnvs.length === 0) return "";
    const side = [mount, ...sideEnvs.map((e) => e.mount)].filter((m) => m !== target);
    return `?with=${encodeURIComponent(side.slice(0, MAX_SIDE_ENVS).join(","))}`;
  };

  // A phone shows one environment: the others stay in the URL for a wider
  // screen, but nothing is read from them here.
  const narrow = useNarrowViewport();
  const shownSide = narrow ? [] : sideEnvs;
  // A folder too big to read falls back to the list of names. With other
  // environments on screen it is one more column that says so.
  const tooMany = secretPaths.length > KV_FOLDER_VALUES_LIMIT;
  const valuesAvailable = list.isSuccess && (!tooMany || shownSide.length > 0);
  const sideNames = (m: string) => across[m]?.keys ?? new Set<string>();
  // With a secret open the list is a narrow rail of names: no values, no reads.
  const folderValues = useKvFolderValues(
    [
      { mount, v2: isV2, paths: secretPaths },
      ...shownSide.map((e) => ({
        mount: e.mount,
        v2: e.v2,
        paths: [...sideNames(e.mount)].filter((k) => !k.endsWith("/")).map((k) => join(folder, k)),
      })),
    ],
    valuesAvailable && !selected,
  );
  const currentEnv: EnvOption = envs.find((e) => e.mount === mount) ?? {
    mount,
    v2: isV2,
    name: mount,
    labeled: false,
    color: null,
  };
  const columns: ValueColumn[] = [
    {
      env: currentEnv,
      names: new Set(keys),
      listing: tooMany ? "too-many" : "ok",
      values: folderValues.values[mount] ?? {},
    },
    ...shownSide.map((e): ValueColumn => ({
      env: e,
      names: sideNames(e.mount),
      listing: listingOf(across[e.mount]),
      values: folderValues.values[e.mount] ?? {},
    })),
  ];

  const presence = React.useMemo<Record<string, EnvPresence>>(() => {
    const out: Record<string, EnvPresence> = {
      [mount]: {
        count: list.isSuccess ? keys.length : null,
        loading: list.isLoading,
        reachable:
          list.isSuccess ||
          (list.error instanceof BaoError && list.error.status === 404),
      },
    };
    for (const env of otherEnvs) {
      const a = across[env.mount];
      out[env.mount] = {
        count: a && !a.loading ? a.keys.size : null,
        loading: a?.loading ?? true,
        reachable: a?.reachable ?? false,
      };
    }
    return out;
  }, [mount, keys.length, list.isSuccess, list.isLoading, list.error, otherEnvs, across]);

  const bulkDelete = useKvBulkDelete(mount);

  async function confirmBulkDelete() {
    if (!deleting) return;
    setDeleteError(null);
    try {
      await bulkDelete.mutateAsync(deleting);
      if (selected && deleting.includes(selected)) setSelected(null);
      setDeleting(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Failed to delete");
    }
  }

  const comparePath = selected ?? folder;

  return (
    <div className="flex h-full flex-col">
      <header className="shrink-0 border-b">
        <KvScopeBar
          mount={mount}
          segments={folderSegs}
          envs={envs}
          projects={projects}
          presence={presence}
          queryFor={queryFor}
          secret={plain ? selected ?? undefined : undefined}
          actions={
            canCreate ? (
              <Button size="sm" onClick={() => setCreating(true)}>
                <Plus /> New secret
              </Button>
            ) : null
          }
        />
      </header>

      <div
        // Columns snap; animating their width re-wrapped the table and the
        // detail text on every frame. The panel content slides in instead.
        className="flex min-h-0 flex-1 flex-col md:grid"
        style={{ gridTemplateColumns: selected ? "1fr 2.2fr" : "1fr 0fr" }}
      >
        {/* list */}
        <section
          className={cn(
            "flex min-h-0 min-w-0 flex-col overflow-hidden",
            selected && "hidden md:flex md:border-r",
          )}
        >
          {list.isLoading ? (
            <ListSkeleton />
          ) : list.isError && !listEmpty ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-medium text-destructive">
                {list.error instanceof BaoError
                  ? list.error.errors.join(", ")
                  : "Could not list this path"}
              </p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
                Your token may not have <span className="font-mono text-xs">list</span>{" "}
                on <span className="font-mono text-xs">{join(mount, folder)}</span>.
              </p>
              <Button
                size="sm"
                variant="outline"
                className="mt-4"
                onClick={() => list.refetch()}
              >
                Try again
              </Button>
            </div>
          ) : (
            <KvTable
              mount={mount}
              folder={folder}
              keys={keys}
              isV2={isV2}
              compact={!!selected}
              selectedPath={selected}
              onSelect={(p) => guard(() => setSelected(p))}
              currentEnv={envs.find((e) => e.mount === mount)}
              otherEnvs={otherEnvs}
              across={across}
              rowMeta={rowMeta.meta}
              metaAvailable={rowMeta.available}
              columns={columns}
              valuesAvailable={valuesAvailable}
              onRetryValues={folderValues.retry}
              sideMounts={sideEnvs.map((e) => e.mount)}
              maxSideMounts={MAX_SIDE_ENVS}
              onToggleSide={toggleSide}
              linkQuery={queryFor(mount)}
              onDeleteRequest={(paths) => {
                setDeleteError(null);
                setDeleting(paths);
              }}
              onNewSecret={canCreate ? () => setCreating(true) : undefined}
              canDelete={canDelete}
              filter={filter}
              onFilterChange={setFilter}
              sort={sort}
              onSortChange={setSort}
            />
          )}
        </section>

        {/* detail */}
        <section
          className={cn(
            "min-h-0 min-w-0 overflow-hidden",
            !selected && "hidden md:block",
          )}
        >
          {selected ? (
            // Mounts when the panel opens, not on every row switch (the detail
            // below is keyed), so browsing between secrets stays instant.
            <div className="flex h-full flex-col duration-200 ease-out animate-in fade-in-0 slide-in-from-right-2">
              <button
                type="button"
                onClick={() => guard(() => setSelected(null))}
                className="flex items-center gap-1 border-b px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground md:hidden"
              >
                <ChevronLeft className="size-4" /> All keys
              </button>
              <div className="min-h-0 flex-1">
                <SecretDetail
                  key={`${namespace}:${mount}:${selected}`}
                  mount={mount}
                  secretPath={selected}
                  onDeleted={() => setSelected(null)}
                  actions={
                    otherEnvs.length ? (
                      <Link
                        href={`/secrets/compare?path=${encodeURIComponent(comparePath)}`}
                        className={buttonVariants({ variant: "ghost", size: "sm" })}
                        title="Compare this secret across environments"
                      >
                        <GitCompare /> Compare
                      </Link>
                    ) : null
                  }
                />
              </div>
            </div>
          ) : null}
        </section>
      </div>

      {creating ? (
        <CreateSecretDialog
          mount={mount}
          folder={folder}
          onClose={() => setCreating(false)}
          onCreated={(p) => {
            setCreating(false);
            if (plain && p.split("/").slice(0, -1).join("/") !== folder) {
              // A nested name lands in another folder, which raw mode lists next, and may
              // add folders above it. Cancel first: an in-flight LIST would land stale.
              const listings = { queryKey: ["kv-list", namespace, mount] };
              void qc.cancelQueries(listings).then(() => qc.invalidateQueries(listings));
            } else {
              list.refetch();
              // An empty folder's own 404 is cached apart from `list`, its parent's listing.
              probe.refetch();
            }
            // Opening the new secret swaps the table for the list beside it,
            // which drops staged edits: ask first, and stay if the answer is no.
            guard(() => setSelected(p));
          }}
        />
      ) : null}

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={confirmBulkDelete}
        title={
          deleting?.length === 1
            ? "Delete this secret?"
            : `Delete ${deleting?.length ?? 0} secrets?`
        }
        description={
          isV2
            ? "Every version and the metadata of each path below is removed. This cannot be undone."
            : "Each path below is removed. This cannot be undone."
        }
        confirmText="delete"
        confirmLabel={
          deleting?.length === 1 ? "Delete secret" : `Delete ${deleting?.length ?? 0}`
        }
        pending={bulkDelete.isPending}
        warning={
          deleting?.length ? (
            <ul className="max-h-40 overflow-auto font-mono text-xs">
              {deleting.map((p) => (
                <li key={p} className="truncate">
                  {mount}/{p}
                </li>
              ))}
            </ul>
          ) : null
        }
        error={deleteError}
      />
    </div>
  );
}

// Uneven widths so the placeholder reads as a list of key names, not a bar chart.
const SKELETON_WIDTHS = ["w-40", "w-28", "w-52", "w-36", "w-24", "w-44"];

function ListSkeleton() {
  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 border-b px-4 py-2 md:px-6">
        <Skeleton className="h-8 w-full max-w-xs rounded-md" />
      </div>
      <ul className="px-4 md:px-6">
        {SKELETON_WIDTHS.map((w, i) => (
          <li key={i} className="flex h-11 items-center gap-3 border-b">
            <Skeleton className="size-3.5 rounded-sm" />
            <Skeleton className="size-4 rounded" />
            <Skeleton className={cn("h-3.5 rounded", w)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function CreateSecretDialog({
  mount,
  folder,
  onClose,
  onCreated,
}: {
  mount: string;
  folder: string;
  onClose: () => void;
  onCreated: (path: string) => void;
}) {
  const { namespace } = useNamespace();
  const { raw } = useTransport();
  const v2 = useKvIsV2(mount);
  const [name, setName] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [changed, setChanged] = React.useState(false);
  const editorRef = React.useRef<EditorHandle>(null);

  const create = useMutation({
    meta: { success: "Secret created", silentError: true },
    mutationFn: async () => {
      const path = join(folder, name.trim());
      const data = editorRef.current!.getData();
      if (v2 === false) {
        // v1: write fields directly at the mount path (no versioning/cas)
        await baoFetch({ path: `${mount}/${path}`, method: "POST", namespace, body: data });
      } else {
        await baoFetch({
          path: `${mount}/data/${path}`,
          method: "POST",
          namespace,
          body: { data, options: { cas: 0 } }, // cas:0 == create only
        });
      }
      return path;
    },
    onSuccess: onCreated,
    onError: (e) => {
      if (e instanceof BaoError && /check-and-set/i.test(e.errors.join(" "))) {
        return setError("A secret already exists at this path. Open it to edit instead.");
      }
      setError(e instanceof BaoError ? e.errors.join(", ") : e instanceof Error ? e.message : "Failed to create");
    },
  });

  return (
    <Dialog open onClose={onClose} className="max-w-xl" dirty={changed || !!name.trim()}>
      <DialogHeader
        title="New secret"
        description={folder ? `In folder /${folder}` : "At the mount root"}
        onClose={onClose}
      />
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          if (!name.trim()) {
            setError("Name is required");
            return;
          }
          // The URL would resolve them to another path, so raw mode could not open the secret.
          if (raw && name.trim().split("/").some((s) => s === "." || s === "..")) {
            setError("Path segments cannot be . or ..");
            return;
          }
          create.mutate();
        }}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="secret-name">Path / name</Label>
          <Input
            id="secret-name"
            placeholder="e.g. api/stripe (subfolders allowed)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="font-mono"
            autoFocus
          />
        </div>
        <div>
          <Label>Data</Label>
          <div className="mt-2">
            <KvKeyValueEditor ref={editorRef} initial={{}} onDirtyChange={setChanged} />
          </div>
        </div>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <DialogCancel onClose={onClose} />
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? "Creating…" : "Create secret"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
