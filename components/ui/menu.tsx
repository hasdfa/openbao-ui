"use client";

import { DropdownMenu } from "@cloudflare/kumo/components/dropdown";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

export function Menu({ trigger, label, children, className, width = 260, align = "start" }: {
  trigger: ReactNode;
  label: string;
  children: (close: () => void) => ReactNode;
  className?: string;
  width?: number;
  align?: "start" | "end";
}) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger render={<button type="button" />} aria-label={label} className={cn("group inline-flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left hover:bg-accent", className)}>
        {trigger}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Positioner align={align} sideOffset={6} className="z-50">
          <DropdownMenu.Popup aria-label={label} style={{ width }} className="max-h-[min(24rem,var(--available-height))] max-w-[var(--available-width)] overflow-auto">
            {children(() => setOpen(false))}
          </DropdownMenu.Popup>
        </DropdownMenu.Positioner>
      </DropdownMenu.Portal>
    </DropdownMenu>
  );
}

export function MenuItem({ children, onSelect, current, disabled, className }: {
  children: ReactNode;
  onSelect: () => void;
  current?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <DropdownMenu.Item onClick={onSelect} closeOnClick={false} disabled={disabled} selected={current} className={className}>
      {children}
    </DropdownMenu.Item>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="px-2 pt-2 text-xs font-medium text-kumo-subtle">{children}</div>;
}
