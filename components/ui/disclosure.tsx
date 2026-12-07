"use client";

import { Collapsible } from "@cloudflare/kumo/components/collapsible";
import type { ReactNode } from "react";
import { useState } from "react";

import { cn } from "@/lib/utils";

export function Disclosure({ label, children, defaultOpen = false, count, tone, className }: {
  label: string;
  children: ReactNode;
  defaultOpen?: boolean;
  count?: number;
  tone?: "default" | "danger";
  className?: string;
}) {
  const [visited, setVisited] = useState(defaultOpen);
  return (
    <Collapsible defaultOpen={defaultOpen} onOpenChange={(open) => { if (open) setVisited(true); }} className={cn("rounded-md border", className)}>
      <Collapsible.DefaultTrigger className={cn("w-full justify-between px-3 py-2 text-sm", tone === "danger" && "text-destructive")}>
        {label}{count != null && <span className="ml-2 text-xs text-muted-foreground">{count}</span>}
      </Collapsible.DefaultTrigger>
      <Collapsible.Panel keepMounted>
        {visited && <div className="border-t p-3">{children}</div>}
      </Collapsible.Panel>
    </Collapsible>
  );
}
