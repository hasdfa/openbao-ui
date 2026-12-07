"use client";

import { Textarea } from "@cloudflare/kumo/components/input";
import { Table } from "@cloudflare/kumo/components/table";
import { Button as ButtonPrimitive } from "@cloudflare/kumo/primitives/button";
import { Eye, EyeOff, Lock, Plus, Trash2, Undo2, X } from "lucide-react";
import * as React from "react";

import { Input } from "@/components/ui/input";
import { CopyButton } from "@/components/copy-button";
import { ColorDot } from "@/components/label-editor";
import { type EnvOption } from "@/components/kv/kv-scope";
import { Button } from "@/components/ui/button";
import { type KvFolderValue } from "@/lib/kv";
import { withNewKeyValue, type NewKey, type PlanError } from "@/lib/kv-drafts";
import { useUnsaved } from "@/lib/unsaved";
import { cn } from "@/lib/utils";

// The rows under a secret in the folder table: one per field, one value cell per
// environment shown. Edits are staged in the table and written only on Save.

export const fieldCell = "border-b px-2 py-0 align-middle";

const quiet = "text-xs text-muted-foreground";

/** What one environment's column says on a secret's header row. */
export function ValueStatus({
  value,
  listed,
  listing,
  total,
  shown,
  onRetry,
}: {
  value?: KvFolderValue;
  /** The environment's own listing contains this secret. */
  listed: boolean;
  /** What is known about that listing; only "ok" can say a secret is absent. */
  listing: ColumnListing;
  total: number;
  shown: number;
  onRetry: () => void;
}) {
  if (listing === "loading") return null;
  if (listing === "failed") return <span className={quiet}>Could not list this path</span>;
  if (listing === "denied") {
    return (
      <span
        className={cn(quiet, "inline-flex items-center gap-1.5")}
        title="Your token cannot list this path in this environment."
      >
        <Lock className="size-3.5" /> No list access
      </span>
    );
  }
  if (!listed) return <span className={cn(quiet, "text-muted-foreground/70")}>Not here</span>;
  if (listing === "too-many") {
    return <span className={quiet}>Too many secrets here to list values</span>;
  }
  if (!value || value.status === "loading") return null;
  if (value.status === "ok") {
    if (!total) return <span className={quiet}>Empty</span>;
    return (
      <span className={cn(quiet, "tabular-nums")}>
        {shown < total ? `${shown} of ${total} fields` : `${total} field${total === 1 ? "" : "s"}`}
      </span>
    );
  }
  if (value.status === "denied") {
    return (
      <span
        className={cn(quiet, "inline-flex items-center gap-1.5")}
        title="Your token can see that this secret exists but cannot read its values."
      >
        <Lock className="size-3.5" /> No read access
      </span>
    );
  }
  if (value.status === "deleted") {
    return <span className={quiet}>Current version is deleted</span>;
  }
  return (
    <span className={cn(quiet, "inline-flex items-center gap-2")}>
      Could not load values
      <ButtonPrimitive
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onRetry();
        }}
        className="relative z-10 rounded-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        Retry
      </ButtonPrimitive>
    </span>
  );
}

/** `denied`: OpenBao refused the listing. `failed`: the request got no usable answer. */
export type ColumnListing = "ok" | "loading" | "denied" | "failed" | "too-many";

export type CellState =
  /** No readable secret in this environment: the header row says why. */
  | { kind: "none" }
  /** `version` is the secret's version this cell was drawn from. */
  | { kind: "missing"; editable: boolean; version: number }
  | { kind: "value"; text: string; editable: boolean; version: number };

/**
 * One value: masked until revealed, copyable, and, where the token may write,
 * editable in place. Committing an edit stages it; nothing is written here.
 */
function ValueCell({
  name,
  where,
  state,
  draft,
  defaultShown,
  big,
  quietActions,
  onStage,
  onRevert,
}: {
  name: string;
  /** " in Staging" when several environments are shown, else "". */
  where: string;
  state: CellState;
  draft?: string;
  defaultShown: boolean;
  /** 44px controls for touch. */
  big: boolean;
  /** Several values per row: show/copy appear with the pointer or focus. */
  quietActions: boolean;
  /** `base` is the version the editor was opened on. */
  onStage: (value: string, base: number) => void;
  onRevert: () => void;
}) {
  const [shown, setShown] = React.useState(defaultShown);
  const [text, setText] = React.useState<string | null>(null); // non-null while editing
  const base = React.useRef(0);
  // Removing a focused textarea fires blur: the first way out wins.
  const closed = React.useRef(true);
  const refocus = React.useRef(false);
  const editButton = React.useRef<HTMLButtonElement>(null);
  const staged = draft !== undefined;
  // The editor and the Undo button both disappear under the keyboard's focus.
  React.useEffect(() => {
    if (text === null && refocus.current) {
      refocus.current = false;
      editButton.current?.focus();
    }
  }, [text, staged]);
  const stored = state.kind === "value" ? state.text : undefined;
  const current = draft ?? stored ?? "";
  // Typing counts before it is staged: closing the tab mid-edit must ask.
  useUnsaved(text !== null && text !== current);
  if (state.kind === "none") return null;

  const size = big ? "size-11" : "size-8";

  function close(next: string | null, byKey: boolean) {
    if (closed.current) return;
    closed.current = true;
    refocus.current = byKey;
    setText(null);
    // Leaving an untouched field is not an edit; Enter on an empty new cell is.
    if (next !== null && (next !== current || (byKey && !staged && stored === undefined))) {
      onStage(next, base.current);
    }
  }

  const editing = text !== null;
  const visible = editing || staged || (shown && stored !== undefined);
  // The editor takes the display's exact box, and the action slot keeps its width
  // whether it holds show/copy, Undo or nothing, so editing never moves the row.
  const box = "block min-w-0 flex-1 rounded border px-1.5 py-1 text-left font-mono leading-5";
  let slot = big ? "min-w-22" : "min-w-16";
  if (quietActions) slot = "min-w-8 [@media(hover:none)]:min-w-16";

  let content: React.ReactNode;
  if (editing) {
    const multiline = current.includes("\n");
    content = (
      <Textarea
        autoFocus
        value={text}
        rows={Math.min(8, text.split("\n").length)}
        aria-label={`${name}${where}`}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
        onBlur={() => close(text, false)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") close(null, true);
          else if (e.key === "Enter" && (!multiline || e.metaKey || e.ctrlKey) && !e.shiftKey) {
            e.preventDefault();
            close(text, true);
          }
        }}
        className={cn(
          box,
          "max-h-40 resize-none border-ring bg-background text-foreground outline-none ring-2 ring-ring/40 [field-sizing:content] [overflow-wrap:anywhere]",
        )}
      />
    );
  } else {
    let body: React.ReactNode = "••••••••••";
    if (visible) body = current || <span className="italic text-muted-foreground/60">empty</span>;
    else if (stored === undefined) body = <span className="text-muted-foreground/50">—</span>;
    let hint = "Edit";
    if (staged) hint = "Not saved yet. Click to edit.";
    else if (stored === undefined) hint = "Add a value";
    const look = cn(
      box,
      "border-transparent text-muted-foreground",
      visible ? "max-h-40 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]" : "truncate",
      staged && "border-amber-500/40 bg-amber-500/10 text-foreground",
    );
    content = state.editable ? (
      <ButtonPrimitive
        ref={editButton}
        type="button"
        onClick={() => {
          base.current = state.version;
          closed.current = false;
          setText(current);
        }}
        title={hint}
        aria-label={`Edit ${name}${where}`}
        className={cn(
          look,
          "cursor-text transition-colors hover:bg-accent/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
        )}
      >
        {body}
      </ButtonPrimitive>
    ) : (
      <span className={look}>{body}</span>
    );
  }

  let actions: React.ReactNode = null;
  if (!editing && staged) {
    actions = (
      <Button
        variant="ghost"
        size="icon"
        className={size}
        onClick={() => {
          refocus.current = true;
          onRevert();
        }}
        title="Undo this change"
        aria-label={`Undo change to ${name}${where}`}
      >
        <Undo2 />
      </Button>
    );
  } else if (!editing && stored !== undefined) {
    actions = (
      <span
        className={cn(
          "flex shrink-0",
          // Floats over the end of the value so three columns keep their width.
          quietActions &&
            "rounded-md bg-background shadow-xs ring-1 ring-border transition-opacity duration-150 [@media(hover:hover)]:absolute [@media(hover:hover)]:right-0 [@media(hover:hover)]:top-1/2 [@media(hover:hover)]:-translate-y-1/2 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:focus-within:opacity-100 [@media(hover:hover)]:group-hover/field:opacity-100",
        )}
      >
        <Button
          variant="ghost"
          size="icon"
          className={size}
          onClick={() => setShown((v) => !v)}
          title={shown ? "Hide" : "Show"}
          aria-label={`${shown ? "Hide" : "Show"} ${name}${where}`}
          aria-pressed={shown}
        >
          {shown ? <EyeOff /> : <Eye />}
        </Button>
        <CopyButton value={stored} className={size} />
      </span>
    );
  }

  return (
    <div className="relative -mx-1.5 flex min-w-0 items-center gap-0.5">
      {content}
      {/* Only an editable cell can swap its actions for Undo or the editor. */}
      {state.editable ? <span className={cn("flex shrink-0 justify-end", slot)}>{actions}</span> : actions}
    </div>
  );
}

/** One field of a secret across the environments shown. */
export function FieldRow({
  name,
  envs,
  cells,
  drafts,
  defaultShown,
  stacked,
  span,
  trailing,
  onStage,
  onRevert,
}: {
  name: string;
  envs: EnvOption[];
  cells: CellState[];
  drafts: (string | undefined)[];
  defaultShown: boolean;
  /** Small screens: the value sits under the key instead of beside it. */
  stacked: boolean;
  /** Columns one value cell covers. */
  span: number;
  /** An empty cell closes the row (the table has a separate actions column). */
  trailing: boolean;
  onStage: (mount: string, value: string, base: number) => void;
  onRevert: (mount: string) => void;
}) {
  const cellFor = (i: number) => (
    <ValueCell
      name={name}
      where={envs.length > 1 ? ` in ${envs[i].name}` : ""}
      state={cells[i]}
      draft={drafts[i]}
      defaultShown={defaultShown}
      big={stacked}
      quietActions={envs.length > 1}
      onStage={(v, base) => onStage(envs[i].mount, v, base)}
      onRevert={() => onRevert(envs[i].mount)}
    />
  );
  return (
    <Table.Row data-field-row className="group/field hover:bg-accent/30">
      <Table.Cell className={cn(fieldCell, "!pl-4 md:!pl-6")} />
      <th
        scope="row"
        colSpan={stacked ? 2 : 1}
        className={cn(fieldCell, "text-left font-normal", stacked && "!pr-4")}
      >
        <span className={cn("flex min-h-9 min-w-0 flex-col justify-center pl-6", stacked && "py-1.5")}>
          <span className="truncate font-mono" title={name}>
            {name}
          </span>
          {stacked ? cellFor(0) : null}
        </span>
      </th>
      {stacked
        ? null
        : envs.map((env, i) => (
            <Table.Cell key={env.mount} colSpan={span} className={cn(fieldCell, !trailing && "!pr-4 md:!pr-6")}>
              {cellFor(i)}
            </Table.Cell>
          ))}
      {trailing && !stacked ? <Table.Cell className={cn(fieldCell, "!pr-4 md:!pr-6")} /> : null}
    </Table.Row>
  );
}

/** A field being added: its name, and a value for each environment that can take it. */
export function NewFieldRow({
  row,
  envs,
  editable,
  locked,
  stacked,
  span,
  trailing,
  onChange,
  onRemove,
}: {
  row: NewKey;
  envs: EnvOption[];
  editable: boolean[];
  /** A save is running: what was sent must not change under it. */
  locked: boolean;
  stacked: boolean;
  span: number;
  trailing: boolean;
  onChange: (next: NewKey) => void;
  onRemove: () => void;
}) {
  const field =
    "h-8 w-full min-w-0 rounded-md border bg-background px-2 font-mono text-sm outline-none transition-[border-color,box-shadow] placeholder:font-sans placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40";
  const valueFor = (i: number) =>
    editable[i] ? (
      <Input
        value={row.values[envs[i].mount] ?? ""}
        disabled={locked}
        onChange={(e) => onChange(withNewKeyValue(row, envs[i].mount, e.target.value))}
        onKeyDown={(e) => e.stopPropagation()}
        placeholder={envs.length > 1 ? `Value in ${envs[i].name}` : "Value"}
        aria-label={`Value${envs.length > 1 ? ` in ${envs[i].name}` : ""}`}
        className={field}
      />
    ) : null;
  return (
    <Table.Row data-field-row className="bg-amber-500/5">
      <Table.Cell className={cn(fieldCell, "!pl-4 md:!pl-6")} />
      <th scope="row" colSpan={stacked ? 2 : 1} className={cn(fieldCell, "font-normal", stacked && "!pr-4")}>
        <span className="flex min-w-0 flex-col gap-1.5 py-1.5 pl-6">
          <span className="flex min-w-0 items-center gap-1">
            <Input
              autoFocus
              value={row.name}
              disabled={locked}
              onChange={(e) => onChange({ ...row, name: e.target.value })}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="FIELD_NAME"
              aria-label="New field name"
              className={field}
            />
            <Button
              variant="ghost"
              size="icon"
              className={stacked ? "size-11 shrink-0" : "size-8 shrink-0"}
              onClick={onRemove}
              title="Remove this new field"
              aria-label="Remove this new field"
            >
              <X />
            </Button>
          </span>
          {stacked ? valueFor(0) : null}
        </span>
      </th>
      {stacked
        ? null
        : envs.map((env, i) => (
            <Table.Cell key={env.mount} colSpan={span} className={cn(fieldCell, !trailing && "!pr-4 md:!pr-6")}>
              {valueFor(i)}
            </Table.Cell>
          ))}
      {trailing && !stacked ? <Table.Cell className={cn(fieldCell, "!pr-4 md:!pr-6")} /> : null}
    </Table.Row>
  );
}

export function AddFieldRow({
  secret,
  span,
  empty = false,
  onAdd,
  onDeleteEmpty,
}: {
  secret: string;
  span: number;
  /** The browsed environment's version has no fields yet. */
  empty?: boolean;
  /** Omitted when the token can't add fields here. */
  onAdd?: () => void;
  /** Offered for an empty secret that sits beside others, e.g. an old placeholder. */
  onDeleteEmpty?: () => void;
}) {
  return (
    <Table.Row data-field-row>
      <Table.Cell className={cn(fieldCell, "!pl-4 md:!pl-6")} />
      <Table.Cell colSpan={span} className={cn(fieldCell, "!pr-4 md:!pr-6")}>
        <div className="ml-4 flex items-center gap-1">
          {onAdd ? (
            <ButtonPrimitive
              type="button"
              onClick={onAdd}
              aria-label={`Add field to ${secret}`}
              className="flex h-8 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              <Plus className="size-3.5" /> {empty ? "Add the first field" : "Add field"}
            </ButtonPrimitive>
          ) : null}
          {onDeleteEmpty ? (
            <ButtonPrimitive
              type="button"
              onClick={onDeleteEmpty}
              aria-label={`Delete empty secret ${secret}`}
              className="flex h-8 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              <Trash2 className="size-3.5" /> Delete empty secret
            </ButtonPrimitive>
          ) : null}
        </div>
      </Table.Cell>
    </Table.Row>
  );
}

/** Staged edits: what is pending, why a save was refused, and the two ways out. */
export function SaveBar({
  changes,
  secrets,
  errors,
  unversioned,
  envName,
  pending,
  onSave,
  onDiscard,
}: {
  changes: number;
  secrets: number;
  /** Some of it goes to KV v1, which keeps no history to go back to. */
  unversioned: boolean;
  errors: PlanError[];
  envName: (mount: string) => string;
  pending: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  return (
    <div className="border-t bg-amber-500/10 px-4 py-2 md:px-6">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium tabular-nums">
          {changes} unsaved change{changes === 1 ? "" : "s"}
          <span className="font-normal text-muted-foreground">
            {" "}
            in {secrets} secret{secrets === 1 ? "" : "s"}.{" "}
            {unversioned
              ? "KV v1 keeps no history: saving replaces what is stored."
              : "Saving writes a new version of each."}
          </span>
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={onDiscard} disabled={pending}>
            Discard
          </Button>
          <Button size="sm" onClick={onSave} disabled={pending}>
            {pending ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>
      {errors.length ? (
        <ul role="alert" className="mt-1.5 flex flex-col gap-0.5 text-sm text-destructive">
          {errors.map((e, i) => (
            <li key={i}>
              {e.mount ? <span className="font-medium">{envName(e.mount)}: </span> : null}
              {e.message}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Column heading for one environment. */
export function EnvHeading({ env }: { env: EnvOption }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 normal-case tracking-normal" title={`${env.mount}/`}>
      <ColorDot color={env.color} className="size-2 shrink-0" />
      <span className={cn("truncate text-xs text-foreground", !env.labeled && "font-mono")}>
        {env.name}
      </span>
    </span>
  );
}
