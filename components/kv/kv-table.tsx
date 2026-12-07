"use client";

import { Checkbox } from "@cloudflare/kumo/components/checkbox";
import { Table } from "@cloudflare/kumo/components/table";
import { Button as ButtonPrimitive } from "@cloudflare/kumo/primitives/button";
import {
  ArrowDownAZ,
  ChevronDown,
  Clock,
  Columns3,
  Eye,
  EyeOff,
  FileKey,
  Folder,
  Search,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { Input } from "@/components/ui/input";
import { CopyButton } from "@/components/copy-button";
import { ColorDot } from "@/components/label-editor";
import { displayValue } from "@/components/kv/kv-fields";
import {
  AddFieldRow,
  type CellState,
  type ColumnListing,
  EnvHeading,
  FieldRow,
  NewFieldRow,
  SaveBar,
  ValueStatus,
} from "@/components/kv/kv-field-rows";
import { RowChevron, type EnvOption } from "@/components/kv/kv-scope";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem, MenuLabel } from "@/components/ui/menu";
import {
  KV_FOLDER_VALUES_LIMIT,
  useKvSaveFields,
  type KvFolderValue,
  type KvRowMeta,
} from "@/lib/kv";
import {
  draftId,
  dropMount,
  planWrites,
  secretId,
  settleEdits,
  type Edits,
  type PlanError,
} from "@/lib/kv-drafts";
import { usePreferences } from "@/lib/preferences";
import { toast } from "@/lib/toast";
import { useUnsaved } from "@/lib/unsaved";
import { cn } from "@/lib/utils";
import { secretsHref } from "@/lib/secrets-href";

export type Sort = "name" | "updated";

export type CrossEnv = Record<
  string,
  { keys: Set<string>; loading: boolean; reachable: boolean; denied: boolean }
>;

/** One environment shown as a column of values. */
export type ValueColumn = {
  env: EnvOption;
  /** What this environment lists at the folder (folders end with "/"). */
  names: Set<string>;
  listing: ColumnListing;
  /** Loaded values by secret path. */
  values: Record<string, KvFolderValue>;
};

const NO_EDITS: Edits = { drafts: {}, newKeys: [] };

const join = (...parts: string[]) =>
  parts.filter(Boolean).join("/").replace(/\/+/g, "/");

/** "2 minutes ago" from an ISO timestamp, or null when there's nothing to show. */
function timeAgo(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  const secs = Math.round((then - Date.now()) / 1000);
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, "second"],
    [60, "minute"],
    [24, "hour"],
    [7, "day"],
    [4.35, "week"],
    [12, "month"],
    [Infinity, "year"],
  ];
  let value = secs;
  for (const [span, unit] of steps) {
    if (Math.abs(value) < span) {
      return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(
        Math.round(value),
        unit,
      );
    }
    value /= span;
  }
  return null;
}

/** True below the `md` breakpoint, after mount. */
export function useNarrowViewport() {
  const [narrow, setNarrow] = React.useState(false);
  React.useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const apply = () => setNarrow(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);
  return narrow;
}

export function KvTable({
  mount,
  folder,
  keys,
  isV2,
  compact,
  selectedPath,
  onSelect,
  currentEnv,
  otherEnvs,
  across,
  rowMeta,
  metaAvailable,
  columns,
  valuesAvailable,
  onRetryValues,
  sideMounts,
  maxSideMounts,
  onToggleSide,
  linkQuery,
  onDeleteRequest,
  canDelete = true,
  onNewSecret,
  filter,
  onFilterChange,
  sort,
  onSortChange,
}: {
  mount: string;
  folder: string;
  keys: string[];
  isV2: boolean;
  compact: boolean;
  selectedPath: string | null;
  onSelect: (path: string) => void;
  currentEnv?: EnvOption;
  otherEnvs: EnvOption[];
  across: CrossEnv;
  rowMeta: Record<string, KvRowMeta>;
  metaAvailable: boolean;
  /** Environments whose values are shown; the first is the one being browsed. */
  columns: ValueColumn[];
  /** False when the folder holds too many secrets to read them all. */
  valuesAvailable: boolean;
  onRetryValues: () => void;
  /** Other environments shown beside this one, and how many may be. */
  sideMounts: string[];
  maxSideMounts: number;
  onToggleSide: (mount: string) => void;
  /** Appended to folder links so the side-by-side set follows you down. */
  linkQuery: string;
  onDeleteRequest: (paths: string[]) => void;
  /** false once OpenBao says the token can't delete here; hides bulk delete. */
  canDelete?: boolean;
  /** Omitted when the token can't create secrets here. */
  onNewSecret?: () => void;
  filter: string;
  onFilterChange: (v: string) => void;
  sort: Sort;
  onSortChange: (s: Sort) => void;
}) {
  const [checked, setChecked] = React.useState<Set<string>>(new Set());
  const filterRef = React.useRef<HTMLInputElement>(null);
  const bodyRef = React.useRef<HTMLDivElement>(null);

  // A phone has no more room for the metadata columns than the split view does.
  const narrow = useNarrowViewport();
  const dense = compact || narrow;
  // Fields and values sit under each secret, so nobody has to open `config` and
  // then `secrets` to find one value. The split view keeps the plain list, and
  // a phone has room for one environment.
  const showValues = valuesAvailable && !compact;
  let cols: ValueColumn[] = [];
  if (showValues) cols = narrow ? columns.slice(0, 1) : columns;
  const multi = cols.length > 1;
  // Per-secret columns describe the browsed environment only; with several
  // side by side each one states its own status on the secret's row instead.
  const showEnvs = !dense && !multi && otherEnvs.length > 0;
  const showMeta = !dense && !multi && isV2;

  // The toolbar toggle sets the baseline; each value's eye flips that one.
  const { prefs } = usePreferences();
  const [revealChoice, setRevealChoice] = React.useState<boolean | null>(null);
  const revealAll = revealChoice ?? prefs.revealSecrets;

  const folders = keys.filter((k) => k.endsWith("/"));
  const own = keys.filter((k) => !k.endsWith("/"));
  const here = new Set(own);
  // Secrets that only another shown environment has still get a row: a missing
  // secret is the first thing a side-by-side view is for.
  const secrets = [
    ...own,
    ...new Set(
      cols.slice(1).flatMap((c) => [...c.names].filter((k) => !k.endsWith("/") && !here.has(k))),
    ),
  ];

  const q = filter.trim().toLowerCase();
  const match = (k: string) => !q || k.toLowerCase().includes(q);
  const fieldsOf = (name: string) => {
    const seen = new Set<string>();
    for (const c of cols) {
      const v = c.values[join(folder, name)];
      if (v?.status === "ok") for (const k of Object.keys(v.data)) seen.add(k);
    }
    return [...seen];
  };
  // A secret that matches by name keeps all its fields; otherwise only the ones
  // that match, so a search for one field shows it and the secret it lives in.
  const shownFields = (name: string) =>
    match(name) ? fieldsOf(name) : fieldsOf(name).filter(match);
  const visibleFolders = folders.filter(match);
  const visibleSecrets = secrets.filter((s) => match(s) || fieldsOf(s).some(match));

  // --- staged edits: typed into cells, written only by Save ---
  const [edits, setEdits] = React.useState<Edits>(NO_EDITS);
  const [saveErrors, setSaveErrors] = React.useState<PlanError[]>([]);
  const nextKeyId = React.useRef(0);
  const saveFields = useKvSaveFields();
  // Opening a secret swaps this table for the list rail; staged edits go with it
  // (the unsaved-changes prompt has already asked).
  const [wasCompact, setWasCompact] = React.useState(compact);
  if (wasCompact !== compact) {
    setWasCompact(compact);
    setEdits(NO_EDITS);
    setSaveErrors([]);
  }
  const shownMounts = new Set(cols.map((c) => c.env.mount));
  const drafts = Object.values(edits.drafts).filter((d) => shownMounts.has(d.mount));
  const changeCount = drafts.length + edits.newKeys.length;
  // Everything retained, not only what is on screen: an edit typed into a
  // column that a narrower window hides is still there to lose.
  useUnsaved(Object.keys(edits.drafts).length + edits.newKeys.length > 0);

  const byMount: Record<string, Record<string, KvFolderValue>> = Object.create(null);
  for (const c of cols) byMount[c.env.mount] = c.values;
  const newKeysShown = edits.newKeys.map((n) => ({
    ...n,
    values: Object.fromEntries(Object.entries(n.values).filter(([m]) => shownMounts.has(m))),
  }));
  const touchedSecrets = new Set([
    ...drafts.map((d) => secretId(d.mount, d.path)),
    ...newKeysShown.flatMap((n) => Object.keys(n.values).map((m) => secretId(m, n.path))),
  ]).size;

  /** `base` is the secret's version when the cell's editor was opened. */
  function stage(mount: string, path: string, key: string, value: string | null, base = 0) {
    setSaveErrors([]);
    setEdits((prev) => {
      const next = { ...prev.drafts };
      const id = draftId(mount, path, key);
      const current = byMount[mount]?.[path];
      if (value === null || current?.status !== "ok") delete next[id];
      else {
        const stored = Object.hasOwn(current.data, key) ? displayValue(current.data[key]) : undefined;
        // Typing the stored value back is not a change.
        if (value === stored) delete next[id];
        // Re-editing a staged value keeps the version it was first typed against.
        else next[id] = { mount, path, key, value, base: prev.drafts[id]?.base ?? base };
      }
      return { ...prev, drafts: next };
    });
  }

  async function saveAll() {
    const sent = { drafts, newKeys: newKeysShown };
    const plan = planWrites({
      ...sent,
      values: byMount,
      isV2: (m) => cols.find((c) => c.env.mount === m)?.env.v2 ?? false,
    });
    if (plan.errors.length) return setSaveErrors(plan.errors);
    const failed = await saveFields.mutateAsync(plan.writes);
    // What was written is done; what failed stays in its cells to retry or undo.
    setEdits((prev) => settleEdits(prev, sent, failed));
    setSaveErrors(failed.map((f) => ({ path: f.path, mount: f.mount, message: `${f.path}: ${f.message}` })));
    const done = plan.writes.length - failed.length;
    if (done) toast.success(`Saved ${done} secret${done === 1 ? "" : "s"}`);
  }

  // A column that leaves the screen takes its staged edits with it, so nothing
  // unseen is ever saved or silently kept.
  function toggleSide(m: string) {
    if (sideMounts.includes(m)) setEdits((prev) => dropMount(prev, m));
    onToggleSide(m);
  }

  // Folders always lead — a file browser that reorders its directories on sort
  // makes the tree harder to hold in your head, not easier.
  const sortedFolders = [...visibleFolders].sort((a, b) => a.localeCompare(b));
  const sortedSecrets = [...visibleSecrets].sort((a, b) => {
    if (sort === "updated") {
      const ta = rowMeta[join(folder, a)]?.updated;
      const tb = rowMeta[join(folder, b)]?.updated;
      if (ta && tb) return new Date(tb).getTime() - new Date(ta).getTime();
      if (ta) return -1;
      if (tb) return 1;
    }
    return a.localeCompare(b);
  });

  // Selection is resolved against what's actually on screen, so filtering or a
  // delete can't leave a phantom count behind — no pruning effect needed.
  const ownSorted = sortedSecrets.filter((s) => here.has(s));
  const secretPaths = new Set(ownSorted.map((s) => join(folder, s)));
  const active = [...checked].filter((p) => secretPaths.has(p));

  // "/" jumps to the filter from anywhere on the page
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (el?.isContentEditable) return;
      e.preventDefault();
      filterRef.current?.focus();
      filterRef.current?.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  function moveFocus(delta: number) {
    const rows = Array.from(
      bodyRef.current?.querySelectorAll<HTMLElement>("[data-row-target]") ?? [],
    );
    if (!rows.length) return;
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const next = at < 0 ? (delta > 0 ? 0 : rows.length - 1) : at + delta;
    rows[Math.max(0, Math.min(rows.length - 1, next))]?.focus();
  }

  function onTableKeyDown(e: React.KeyboardEvent) {
    // Arrows walk the secret and folder rows, not the controls inside a field row.
    if ((e.target as HTMLElement).closest("[data-field-row]")) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      moveFocus(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveFocus(-1);
    }
  }

  const allChecked = ownSorted.length > 0 && active.length === ownSorted.length;
  const someChecked = active.length > 0 && !allChecked;

  function toggleAll() {
    setChecked(allChecked ? new Set() : new Set(secretPaths));
  }
  function toggleOne(path: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  }

  const nothingHere = keys.length === 0 && secrets.length === 0;
  const filteredOut = !nothingHere && sortedFolders.length + sortedSecrets.length === 0;
  const fieldCount = sortedSecrets.reduce((n, s) => n + shownFields(s).length, 0);
  // With one environment its value runs on under the per-secret columns and the
  // actions column, all empty on a field's row.
  const valueSpan = multi ? 1 : 2 + (showEnvs ? 1 : 0) + (showMeta ? 2 : 0);
  // Everything right of the checkbox on a row that spans the table.
  let rowSpan = 1 + valueSpan;
  if (narrow) rowSpan = 2;
  else if (multi) rowSpan = cols.length + 2;
  let nameWidth: string | undefined;
  if (!dense) nameWidth = "w-[28rem]";
  if (!dense && showValues) nameWidth = multi ? "w-[17rem]" : "w-[22rem]";
  const envLabel = (m: string) => cols.find((c) => c.env.mount === m)?.env.name ?? m;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* toolbar */}
      {!nothingHere ? (
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2 md:px-6">
          <div className="relative w-full min-w-0 md:max-w-xs md:flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={filterRef}
              value={filter}
              onChange={(e) => onFilterChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && filter) {
                  e.stopPropagation();
                  onFilterChange("");
                } else if (e.key === "ArrowDown") {
                  e.preventDefault();
                  moveFocus(1);
                }
              }}
              aria-label={showValues ? "Filter secrets and fields at this path" : "Filter keys at this path"}
              placeholder={showValues ? "Filter secrets and fields…" : "Filter by name…"}
              className="h-8 w-full rounded-md border bg-transparent pl-8 pr-8 text-sm transition-[border-color,box-shadow] placeholder:text-muted-foreground hover:border-foreground/20 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            />
            {filter ? (
              <ButtonPrimitive
                type="button"
                onClick={() => {
                  onFilterChange("");
                  filterRef.current?.focus();
                }}
                aria-label="Clear filter"
                className="absolute right-1 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                <X className="size-3.5" />
              </ButtonPrimitive>
            ) : (
              <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 font-mono text-[10px] text-muted-foreground/70 md:block">
                /
              </kbd>
            )}
          </div>

          {isV2 && !compact ? (
            <div className="flex items-center rounded-md border p-0.5">
              <SortButton
                active={sort === "name"}
                onClick={() => onSortChange("name")}
                icon={ArrowDownAZ}
                label="Name"
              />
              <SortButton
                active={sort === "updated"}
                onClick={() => onSortChange("updated")}
                icon={Clock}
                label="Recent"
                disabled={!metaAvailable}
                title={
                  metaAvailable
                    ? "Sort by last change"
                    : "Too many keys here to load change times"
                }
              />
            </div>
          ) : null}

          {showValues && fieldCount > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={revealAll}
              onClick={() => setRevealChoice(!revealAll)}
            >
              {revealAll ? <EyeOff /> : <Eye />}
              {revealAll ? "Hide values" : "Show values"}
            </Button>
          ) : null}

          {!compact && !narrow && otherEnvs.length > 0 ? (
            <Menu
              label="Environments shown side by side"
              width={280}
              className="h-8 gap-2 px-3 text-xs font-medium"
              trigger={
                <>
                  <Columns3 className="size-4 shrink-0" />
                  Environments
                  {multi ? (
                    <span className="tabular-nums text-muted-foreground">{cols.length}</span>
                  ) : null}
                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 group-aria-expanded:rotate-180" />
                </>
              }
            >
              {() => (
                <>
                  <MenuLabel>Show beside {currentEnv?.name ?? mount}</MenuLabel>
                  {otherEnvs.map((env) => {
                    const on = sideMounts.includes(env.mount);
                    const there = across[env.mount];
                    let note: string | null = null;
                    if (there && !there.loading) {
                      if (!there.reachable) note = there.denied ? "no access" : "unavailable";
                      else if (there.keys.size === 0) note = "not here";
                    }
                    return (
                      <MenuItem
                        key={env.mount}
                        current={on}
                        disabled={!on && sideMounts.length >= maxSideMounts}
                        onSelect={() => toggleSide(env.mount)}
                      >
                        <ColorDot color={env.color} className="size-2 shrink-0" />
                        <span className={cn("min-w-0 flex-1 truncate", !env.labeled && "font-mono text-[13px]")}>
                          {env.name}
                        </span>
                        {note ? (
                          <span className="shrink-0 text-[11px] text-muted-foreground">{note}</span>
                        ) : null}
                      </MenuItem>
                    );
                  })}
                </>
              )}
            </Menu>
          ) : null}

          <span className="ml-auto whitespace-nowrap text-xs tabular-nums text-muted-foreground">
            {summary(sortedFolders.length, sortedSecrets.length, showValues ? fieldCount : null, !!q)}
          </span>
        </div>
      ) : null}

      {!valuesAvailable && !compact && own.length > KV_FOLDER_VALUES_LIMIT ? (
        <p className="border-b px-4 py-2 text-xs text-muted-foreground md:px-6">
          Fields and values are listed for folders of up to {KV_FOLDER_VALUES_LIMIT} secrets.
          Open a secret to see its fields.
        </p>
      ) : null}

      {/* bulk action bar — only appears with a selection, never a hover reveal */}
      {active.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3 border-b bg-accent/50 px-4 py-2 md:px-6">
          <span className="text-sm font-medium tabular-nums">
            {active.length} selected
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setChecked(new Set())}
          >
            Clear
          </Button>
          {canDelete ? (
            <Button
              size="sm"
              variant="destructive"
              className="ml-auto"
              onClick={() => onDeleteRequest(active)}
            >
              <Trash2 /> Delete {active.length}
            </Button>
          ) : null}
        </div>
      ) : null}

      <div
        ref={bodyRef}
        onKeyDown={onTableKeyDown}
        className="min-h-0 flex-1 overflow-auto"
      >
        {nothingHere || filteredOut ? null : (
          <Table className="w-full table-fixed border-separate border-spacing-0 text-sm">
            <Table.Header>
              <Table.Row className="[&>th]:sticky [&>th]:top-0 [&>th]:z-20 [&>th]:border-b [&>th]:bg-background [&>th]:px-2 [&>th]:py-2 [&>th]:text-left [&>th]:text-[11px] [&>th]:font-medium [&>th]:uppercase [&>th]:tracking-wide [&>th]:text-muted-foreground">
                <Table.Head className="w-10 !pl-4 md:!pl-6">
                  {ownSorted.length ? (
                    <>
                      <Checkbox
                        checked={allChecked}
                        indeterminate={someChecked}
                        onCheckedChange={toggleAll}
                        aria-label={
                          allChecked ? "Clear selection" : "Select all secrets here"
                        }
                        className="size-3.5 cursor-pointer accent-[var(--color-primary)]"
                      />
                    </>
                  ) : null}
                </Table.Head>
                <Table.Head className={nameWidth}>{showValues ? "Name" : "Key"}</Table.Head>
                {narrow
                  ? null
                  : cols.map((c) => (
                      <Table.Head key={c.env.mount}>{multi ? <EnvHeading env={c.env} /> : "Value"}</Table.Head>
                    ))}
                {showEnvs ? <Table.Head className="w-32">Environments</Table.Head> : null}
                {showMeta ? <Table.Head className="w-14">Ver</Table.Head> : null}
                {showMeta ? <Table.Head className="w-32">Last change</Table.Head> : null}
                <Table.Head className={cn(showValues ? "w-20" : "w-12", (dense || showValues) && "!pr-4 md:!pr-6")}>
                  <span className="sr-only">Row actions</span>
                </Table.Head>
                {dense || showValues ? null : <Table.Head className="!pr-4 md:!pr-6" />}
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {sortedFolders.map((name) => (
                <Row
                  key={name}
                  kind="folder"
                  name={name.replace(/\/$/, "")}
                  rawKey={name}
                  href={secretsHref(mount, join(folder, name)) + linkQuery}
                  path={join(folder, name)}
                  dense={dense}
                  showEnvs={showEnvs}
                  showMeta={showMeta}
                  valueCells={narrow ? undefined : cols.map(() => null)}
                  flush={showValues}
                  currentEnv={currentEnv}
                  otherEnvs={otherEnvs}
                  across={across}
                />
              ))}
              {sortedSecrets.map((name) => {
                const path = join(folder, name);
                const mine = here.has(name);
                const fields = shownFields(name);
                const envs = cols.map((c) => c.env);
                const state = (c: ValueColumn, k: string): CellState => {
                  const v = c.values[path];
                  if (v?.status !== "ok") return { kind: "none" };
                  // Small screens read; editing there is the secret's own page.
                  const editable = v.canEdit && !narrow && !saveFields.isPending;
                  return Object.hasOwn(v.data, k)
                    ? { kind: "value", text: displayValue(v.data[k]), editable, version: v.version }
                    : { kind: "missing", editable, version: v.version };
                };
                const browsed = mine ? cols[0]?.values[path] : undefined;
                const emptyHere = browsed?.status === "ok" && Object.keys(browsed.data).length === 0;
                // Only beside other entries: deleting a folder's last secret makes the folder vanish.
                const deletable =
                  emptyHere && canDelete && keys.length > 1 && !fields.length &&
                  !edits.newKeys.some((n) => n.path === path);
                const canAdd = cols.map((c) => {
                  const v = c.values[path];
                  return v?.status === "ok" && v.canEdit && !narrow;
                });
                const addable = canAdd.some(Boolean);
                const statuses = cols.map((c) => {
                  const v = c.values[path];
                  const has = v?.status === "ok" ? Object.keys(v.data) : [];
                  return (
                    <ValueStatus
                      key={c.env.mount}
                      value={v}
                      listed={c.names.has(name)}
                      listing={c.listing}
                      total={has.length}
                      shown={has.filter((k) => fields.includes(k)).length}
                      onRetry={onRetryValues}
                    />
                  );
                });
                return (
                  <React.Fragment key={name}>
                    <Row
                      kind="secret"
                      name={name}
                      rawKey={name}
                      path={path}
                      selected={selectedPath === path}
                      onOpen={
                        mine
                          ? () => {
                              // The rail beside an open secret filters by name only: a
                              // secret found by one of its fields would drop out of it.
                              if (!match(name)) onFilterChange("");
                              onSelect(path);
                            }
                          : undefined
                      }
                      checked={checked.has(path)}
                      onCheck={mine ? () => toggleOne(path) : undefined}
                      meta={rowMeta[path]}
                      metaAvailable={metaAvailable && mine}
                      dense={dense}
                      showEnvs={showEnvs}
                      showMeta={showMeta}
                      valueCells={showValues && !narrow ? statuses : undefined}
                      note={showValues && narrow ? statuses[0] : undefined}
                      flush={showValues}
                      group={showValues}
                      currentEnv={currentEnv}
                      otherEnvs={otherEnvs}
                      across={across}
                      fullPath={mine ? `${mount}/${path}` : undefined}
                    />
                    {cols.some(
                      (c) =>
                        c.listing === "ok" &&
                        c.names.has(name) &&
                        (c.values[path]?.status ?? "loading") === "loading",
                    ) ? (
                      <Table.Row aria-hidden>
                        <Table.Cell className={cn(cell, "!pl-4 md:!pl-6")} />
                        <Table.Cell className={cn(cell, "!pr-4 md:!pr-6")} colSpan={rowSpan}>
                          <span className="flex h-9 items-center pl-6">
                            <span className="block h-3 w-40 animate-pulse rounded bg-muted" />
                          </span>
                        </Table.Cell>
                      </Table.Row>
                    ) : null}
                    {fields.map((k) => (
                      <FieldRow
                        // Remounts on the toolbar toggle, which resets each value to it.
                        key={`${k}:${revealAll}`}
                        name={k}
                        envs={envs}
                        cells={cols.map((c) => state(c, k))}
                        drafts={cols.map((c) => edits.drafts[draftId(c.env.mount, path, k)]?.value)}
                        defaultShown={revealAll}
                        stacked={narrow}
                        span={valueSpan}
                        trailing={multi}
                        onStage={(m, v, base) => stage(m, path, k, v, base)}
                        onRevert={(m) => stage(m, path, k, null)}
                      />
                    ))}
                    {edits.newKeys
                      .filter((n) => n.path === path)
                      .map((n) => (
                        <NewFieldRow
                          key={n.id}
                          row={n}
                          envs={envs}
                          editable={canAdd}
                          locked={saveFields.isPending}
                          stacked={narrow}
                          span={valueSpan}
                          trailing={multi}
                          onChange={(next) => {
                            setSaveErrors([]);
                            setEdits((prev) => ({
                              ...prev,
                              newKeys: prev.newKeys.map((x) => (x.id === n.id ? next : x)),
                            }));
                          }}
                          onRemove={() =>
                            setEdits((prev) => ({
                              ...prev,
                              newKeys: prev.newKeys.filter((x) => x.id !== n.id),
                            }))
                          }
                        />
                      ))}
                    {(addable || deletable) && !q ? (
                      <AddFieldRow
                        secret={name}
                        span={rowSpan}
                        empty={emptyHere}
                        onAdd={
                          addable
                            ? () =>
                                setEdits((prev) => ({
                                  ...prev,
                                  newKeys: [
                                    ...prev.newKeys,
                                    { id: `new-${nextKeyId.current++}`, path, name: "", values: {} },
                                  ],
                                }))
                            : undefined
                        }
                        onDeleteEmpty={deletable ? () => onDeleteRequest([path]) : undefined}
                      />
                    ) : null}
                  </React.Fragment>
                );
              })}
            </Table.Body>
          </Table>
        )}

        {filteredOut ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium">No key matches “{filter}”</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {keys.length} {keys.length === 1 ? "key" : "keys"} at this path.
            </p>
            <Button
              size="sm"
              variant="outline"
              className="mt-4"
              onClick={() => {
                onFilterChange("");
                filterRef.current?.focus();
              }}
            >
              Clear filter
            </Button>
          </div>
        ) : null}

        {nothingHere ? (
          <EmptyPath
            folder={folder}
            otherEnvs={otherEnvs}
            across={across}
            onNewSecret={onNewSecret}
          />
        ) : null}
      </div>

      {/* Below the list, so staging the first edit does not push the rows down. */}
      {changeCount > 0 ? (
        <SaveBar
          changes={changeCount}
          secrets={touchedSecrets}
          unversioned={cols.some(
            (c) =>
              !c.env.v2 &&
              (drafts.some((d) => d.mount === c.env.mount) ||
                newKeysShown.some((n) => c.env.mount in n.values)),
          )}
          errors={saveErrors}
          envName={envLabel}
          pending={saveFields.isPending}
          onSave={saveAll}
          onDiscard={() => {
            setEdits(NO_EDITS);
            setSaveErrors([]);
          }}
        />
      ) : null}
    </div>
  );
}

function summary(
  folders: number,
  secrets: number,
  fields: number | null,
  filtered: boolean,
) {
  const parts = [];
  if (folders) parts.push(`${folders} folder${folders === 1 ? "" : "s"}`);
  if (secrets) parts.push(`${secrets} secret${secrets === 1 ? "" : "s"}`);
  if (fields) parts.push(`${fields} field${fields === 1 ? "" : "s"}`);
  if (!parts.length) return "nothing here";
  return `${filtered ? "showing " : ""}${parts.join(" · ")}`;
}

function SortButton({
  active,
  onClick,
  icon: Icon,
  label,
  disabled,
  title,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ElementType;
  label: string;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <ButtonPrimitive
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-pressed={active}
      className={cn(
        "flex h-6 items-center gap-1.5 rounded px-2 text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-40",
        active
          ? "bg-secondary font-medium text-secondary-foreground"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      <Icon className="size-3.5" />
      {label}
    </ButtonPrimitive>
  );
}

const cell =
  "border-b px-2 py-0 align-middle transition-colors duration-150";

function Row({
  kind,
  name,
  rawKey,
  path,
  fullPath,
  href,
  selected = false,
  onOpen,
  checked = false,
  onCheck,
  meta,
  metaAvailable = false,
  dense,
  showEnvs,
  showMeta,
  valueCells,
  note,
  flush = false,
  group = false,
  currentEnv,
  otherEnvs,
  across,
}: {
  kind: "folder" | "secret";
  name: string;
  rawKey: string;
  path: string;
  fullPath?: string;
  href?: string;
  selected?: boolean;
  onOpen?: () => void;
  checked?: boolean;
  onCheck?: () => void;
  meta?: KvRowMeta;
  metaAvailable?: boolean;
  dense: boolean;
  showEnvs: boolean;
  showMeta: boolean;
  /** One cell per environment column; undefined when the table has none. */
  valueCells?: React.ReactNode[];
  /** Shown beside the name where there are no value columns (small screens). */
  note?: React.ReactNode;
  /** The actions column is the last one (no trailing spacer). */
  flush?: boolean;
  /** This row heads the field rows of one secret. */
  group?: boolean;
  currentEnv?: EnvOption;
  otherEnvs: EnvOption[];
  across: CrossEnv;
}) {
  const isFolder = kind === "folder";
  let tone = "hover:bg-accent/45";
  if (selected) tone = "bg-accent";
  else if (group) tone = cn("bg-muted/50", onOpen && "hover:bg-accent/60");
  // ::after stretches over the whole <Table.Row> (the nearest positioned ancestor), so
  // a click anywhere on the row opens it while the checkbox and copy stay live.
  const target =
    "flex h-11 min-w-0 items-center gap-2 text-left focus:outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring/70";

  const label = (
    <>
      {isFolder ? (
        <Folder className="size-4 shrink-0 text-muted-foreground" />
      ) : (
        <FileKey
          className={cn(
            "size-4 shrink-0",
            selected ? "text-primary" : "text-muted-foreground",
          )}
        />
      )}
      <span
        className={cn(
          "truncate font-mono",
          isFolder ? "font-medium" : selected ? "font-medium text-foreground" : "",
        )}
      >
        {name}
      </span>
      {isFolder ? <RowChevron /> : null}
    </>
  );

  return (
    <Table.Row
      className={cn("group/row relative", tone)}
    >
      <Table.Cell className={cn(cell, "!pl-4 md:!pl-6")}>
        {isFolder || !onCheck ? (
          <span className="block size-3.5" />
        ) : (
          <Checkbox
            checked={checked}
            onCheckedChange={onCheck}
            aria-label={`Select ${path}`}
            className="relative z-10 size-3.5 cursor-pointer accent-[var(--color-primary)]"
          />
        )}
      </Table.Cell>

      <Table.Cell className={cell}>
        {isFolder ? (
          <Link href={href!} data-row-target className={target}>
            {label}
          </Link>
        ) : onOpen ? (
          <div className="flex min-w-0 items-center gap-2">
            <ButtonPrimitive
              type="button"
              onClick={onOpen}
              data-row-target
              title={group ? `Open ${name}: edit, history, settings` : undefined}
              className={cn(target, "flex-1")}
            >
              {label}
            </ButtonPrimitive>
            {/* Beside the button, not in it: the status can hold a Retry button. */}
            {note ? <span className="shrink-0">{note}</span> : null}
          </div>
        ) : (
          // Only another environment has this secret: nothing to open here.
          <span className="flex h-11 min-w-0 items-center gap-2 opacity-60">{label}</span>
        )}
      </Table.Cell>

      {valueCells?.map((content, i) => (
        <Table.Cell key={i} className={cell}>
          {content}
        </Table.Cell>
      ))}

      {showEnvs ? (
        <Table.Cell className={cell}>
          <EnvDots
            rawKey={rawKey}
            currentEnv={currentEnv}
            otherEnvs={otherEnvs}
            across={across}
            name={name}
          />
        </Table.Cell>
      ) : null}

      {showMeta ? (
        <Table.Cell className={cn(cell, "tabular-nums text-muted-foreground")}>
          {isFolder ? (
            <span className="text-muted-foreground/40">—</span>
          ) : meta ? (
            <span title={`Current version ${meta.version}`}>v{meta.version}</span>
          ) : metaAvailable ? (
            <span className="block h-3 w-6 animate-pulse rounded bg-muted" />
          ) : (
            <span className="text-muted-foreground/40">—</span>
          )}
        </Table.Cell>
      ) : null}

      {showMeta ? (
        <Table.Cell className={cn(cell, "tabular-nums text-muted-foreground")}>
          {isFolder ? (
            <span className="text-muted-foreground/40">—</span>
          ) : meta?.updated ? (
            <span title={new Date(meta.updated).toLocaleString()}>
              {timeAgo(meta.updated) ?? "—"}
            </span>
          ) : metaAvailable ? (
            <span className="block h-3 w-20 animate-pulse rounded bg-muted" />
          ) : (
            <span className="text-muted-foreground/40">—</span>
          )}
        </Table.Cell>
      ) : null}

      <Table.Cell className={cn(cell, (dense || flush) && "!pr-4 md:!pr-6")}>
        {fullPath ? (
          <div className="flex items-center justify-end gap-1">
            <div className="relative z-10 transition-opacity duration-150 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:focus-within:opacity-100 [@media(hover:hover)]:group-hover/row:opacity-100">
              <CopyButton value={fullPath} />
            </div>
            {/* Its fields are listed below, so the row needs to say it still opens. */}
            {group ? <RowChevron /> : null}
          </div>
        ) : null}
      </Table.Cell>
      {dense || flush ? null : <Table.Cell className={cn(cell, "!pr-4 md:!pr-6")} />}
    </Table.Row>
  );
}

/**
 * Which other environments hold this exact key. One listing per environment
 * covers every row, so this costs nothing per row.
 */
function EnvDots({
  rawKey,
  name,
  currentEnv,
  otherEnvs,
  across,
}: {
  rawKey: string;
  name: string;
  currentEnv?: EnvOption;
  otherEnvs: EnvOption[];
  across: CrossEnv;
}) {
  // Same order as the environment strip above, so a dot sits in the same slot
  // on every row and drift shows up as a gap in a column.
  const ordered = currentEnv
    ? [...otherEnvs, currentEnv].sort((a, b) => a.name.localeCompare(b.name))
    : otherEnvs;
  const state = ordered.map((env) => {
    if (env.mount === currentEnv?.mount) {
      return { env, loading: false, present: true, unknown: false };
    }
    const a = across[env.mount];
    return {
      env,
      loading: a?.loading ?? true,
      present: !!a?.keys.has(rawKey),
      unknown: a ? !a.reachable : true,
    };
  });

  const present = state.filter((s) => s.present).length;
  const total = state.length;
  const missing = state.filter((s) => !s.present && !s.unknown).map((s) => s.env.name);
  const loading = state.some((s) => s.loading);

  const title = loading
    ? "Checking other environments…"
    : missing.length
      ? `${name} is missing in ${missing.join(", ")}`
      : `${name} is in every environment`;

  return (
    <span className="flex items-center gap-1.5" title={title}>
      <span className="flex items-center gap-1">
        {state.slice(0, 5).map((s) =>
          s.loading ? (
            <span
              key={s.env.mount}
              className="size-2 animate-pulse rounded-full bg-muted-foreground/25"
            />
          ) : s.present ? (
            <ColorDot key={s.env.mount} color={s.env.color} className="size-2" />
          ) : (
            <span
              key={s.env.mount}
              className={cn(
                "size-2 rounded-full border border-dashed",
                s.unknown ? "border-muted-foreground/30" : "border-muted-foreground/60",
              )}
            />
          ),
        )}
        {state.length > 5 ? (
          <span className="text-[10px] text-muted-foreground">
            +{state.length - 5}
          </span>
        ) : null}
      </span>
      {!loading && missing.length ? (
        <span className="text-[11px] tabular-nums text-muted-foreground">
          {present}/{total}
        </span>
      ) : null}
      <span className="sr-only">{title}</span>
    </span>
  );
}

/**
 * The empty state does real work: at a path that exists elsewhere it says so
 * and offers the jump, instead of pretending the key was never created.
 */
function EmptyPath({
  folder,
  otherEnvs,
  across,
  onNewSecret,
}: {
  folder: string;
  otherEnvs: EnvOption[];
  across: CrossEnv;
  /** Omitted when the token can't create secrets here. */
  onNewSecret?: () => void;
}) {
  const elsewhere = otherEnvs
    .map((env) => ({ env, count: across[env.mount]?.keys.size ?? 0 }))
    .filter((e) => e.count > 0);

  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <div className="mb-4 flex size-11 items-center justify-center rounded-2xl border bg-muted/40 text-muted-foreground">
        <FileKey className="size-5" />
      </div>
      <p className="text-sm font-medium">
        {folder ? "Nothing at this path yet" : "This environment is empty"}
      </p>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">
        Secrets are created at a path — {" "}
        <span className="font-mono text-xs">
          {folder ? `${folder}/database` : "payments/config"}
        </span>
        . Folders appear on their own once a secret sits inside one.
      </p>
      {onNewSecret ? (
        <Button size="sm" className="mt-4" onClick={onNewSecret}>
          New secret here
        </Button>
      ) : null}

      {elsewhere.length ? (
        <div className="mt-8 border-t pt-6">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            This path exists elsewhere
          </p>
          <ul className="mt-2 flex flex-wrap justify-center gap-1.5">
            {elsewhere.map(({ env, count }) => (
              <li key={env.mount}>
                <Link
                  href={secretsHref(env.mount, folder)}
                  className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors duration-150 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <ColorDot color={env.color} className="size-2" />
                  <span className={cn(!env.labeled && "font-mono")}>{env.name}</span>
                  <span className="tabular-nums text-muted-foreground">{count}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
