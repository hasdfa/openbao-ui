"use client";

import { Eye, EyeOff, Lock } from "lucide-react";
import * as React from "react";

import { CopyButton } from "@/components/copy-button";
import { ColorDot } from "@/components/label-editor";
import { type EnvOption } from "@/components/kv/kv-scope";
import { Button } from "@/components/ui/button";
import { type KvFolderValue } from "@/lib/kv";
import { cn } from "@/lib/utils";

// The rows under a secret in the folder table: one per field, one value cell per
// environment shown.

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
    if (!total) return <span className={quiet}>No fields</span>;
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
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onRetry();
        }}
        className="relative z-10 rounded-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        Retry
      </button>
    </span>
  );
}

/** `denied`: OpenBao refused the listing. `failed`: the request got no usable answer. */
export type ColumnListing = "ok" | "loading" | "denied" | "failed" | "too-many";

export type CellState =
  /** No readable secret in this environment: the header row says why. */
  | { kind: "none" }
  /** The secret is readable there but has no such field. */
  | { kind: "missing" }
  | { kind: "value"; text: string };

/** One value: masked until revealed, and copyable. */
function ValueCell({
  name,
  where,
  state,
  defaultShown,
  big,
  quietActions,
}: {
  name: string;
  /** " in Staging" when several environments are shown, else "". */
  where: string;
  state: CellState;
  defaultShown: boolean;
  /** 44px controls for touch. */
  big: boolean;
  /** Several values per row: show/copy appear with the pointer or focus. */
  quietActions: boolean;
}) {
  const [shown, setShown] = React.useState(defaultShown);
  if (state.kind === "none") return null;

  const stored = state.kind === "value" ? state.text : undefined;
  const size = big ? "size-11" : "size-8";
  const visible = shown && stored !== undefined;
  let body: React.ReactNode = "••••••••••";
  if (visible) body = stored || <span className="italic text-muted-foreground/60">empty</span>;
  else if (stored === undefined) body = <span className="text-muted-foreground/50">—</span>;

  return (
    <div className="relative -mx-1.5 flex min-w-0 items-center gap-0.5">
      <span
        className={cn(
          "block min-w-0 flex-1 rounded px-1.5 py-1 text-left font-mono text-muted-foreground",
          visible ? "max-h-40 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]" : "truncate",
        )}
      >
        {body}
      </span>
      {stored !== undefined ? (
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
      ) : null}
    </div>
  );
}

/** One field of a secret across the environments shown. */
export function FieldRow({
  name,
  envs,
  cells,
  defaultShown,
  stacked,
  span,
  trailing,
}: {
  name: string;
  envs: EnvOption[];
  cells: CellState[];
  defaultShown: boolean;
  /** Small screens: the value sits under the key instead of beside it. */
  stacked: boolean;
  /** Columns one value cell covers. */
  span: number;
  /** An empty cell closes the row (the table has a separate actions column). */
  trailing: boolean;
}) {
  const cellFor = (i: number) => (
    <ValueCell
      name={name}
      where={envs.length > 1 ? ` in ${envs[i].name}` : ""}
      state={cells[i]}
      defaultShown={defaultShown}
      big={stacked}
      quietActions={envs.length > 1}
    />
  );
  return (
    <tr data-field-row className="group/field hover:bg-accent/30">
      <td className={cn(fieldCell, "!pl-4 md:!pl-6")} />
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
            <td key={env.mount} colSpan={span} className={cn(fieldCell, !trailing && "!pr-4 md:!pr-6")}>
              {cellFor(i)}
            </td>
          ))}
      {trailing && !stacked ? <td className={cn(fieldCell, "!pr-4 md:!pr-6")} /> : null}
    </tr>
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
