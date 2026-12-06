"use client";

import { Eye, EyeOff, Lock } from "lucide-react";
import * as React from "react";

import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import { type KvFolderValue } from "@/lib/kv";
import { cn } from "@/lib/utils";

// The rows under a secret in the folder table: one per field.

export const fieldCell = "border-b px-2 py-0 align-middle";

const quiet = "text-xs text-muted-foreground";

/** What a secret's header row says about its values: how many, or why none. */
export function ValueStatus({
  value,
  total,
  shown,
  onRetry,
}: {
  value?: KvFolderValue;
  total: number;
  shown: number;
  onRetry: () => void;
}) {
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

/** One field of a secret: its value masked until revealed, and copyable. */
export function FieldRow({
  name,
  value,
  defaultShown,
  stacked,
  span,
}: {
  name: string;
  value: string;
  defaultShown: boolean;
  /** Small screens: the value sits under the key instead of beside it. */
  stacked: boolean;
  /** Columns the value cell covers. */
  span: number;
}) {
  const [shown, setShown] = React.useState(defaultShown);
  // 44px controls for touch.
  const size = stacked ? "size-11" : "size-8";

  const cell = (
    <div className="-mx-1.5 flex min-w-0 items-center gap-0.5">
      <span
        className={cn(
          "block min-w-0 flex-1 px-1.5 py-1 font-mono text-muted-foreground",
          // A revealed value is there to be read: wrap it. Bullets stay one line.
          shown ? "max-h-40 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]" : "truncate",
        )}
      >
        {shown ? value || <span className="italic text-muted-foreground/60">empty</span> : "••••••••••"}
      </span>
      <span className="flex shrink-0">
        <Button
          variant="ghost"
          size="icon"
          className={size}
          onClick={() => setShown((v) => !v)}
          title={shown ? "Hide" : "Show"}
          aria-label={`${shown ? "Hide" : "Show"} ${name}`}
          aria-pressed={shown}
        >
          {shown ? <EyeOff /> : <Eye />}
        </Button>
        <CopyButton value={value} className={size} />
      </span>
    </div>
  );

  return (
    <tr data-field-row className="hover:bg-accent/30">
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
          {stacked ? cell : null}
        </span>
      </th>
      {stacked ? null : (
        <td colSpan={span} className={cn(fieldCell, "!pr-4 md:!pr-6")}>
          {cell}
        </td>
      )}
    </tr>
  );
}
