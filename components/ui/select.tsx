"use client";

import { Select as KumoSelect } from "@cloudflare/kumo/components/select";

import { cn } from "@/lib/utils";

export function Select<T extends string | number>({
  value, onValueChange, items, className, ...props
}: {
  value: T | null;
  onValueChange: (value: T) => void;
  items: ReadonlyArray<{ value: T; label: string }>;
  id?: string;
  "aria-label"?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <KumoSelect<T>
      {...props}
      items={items}
      value={value}
      onValueChange={(next) => { if (next !== null) onValueChange(next); }}
      className={cn("w-full min-w-0 max-w-full text-sm", className)}
    />
  );
}
