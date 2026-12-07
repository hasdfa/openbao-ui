"use client";

import { Tabs as KumoTabs } from "@cloudflare/kumo/primitives/tabs";

import { cn } from "@/lib/utils";

export function Tabs({ className, ...props }: KumoTabs.Root.Props) {
  return <KumoTabs.Root {...props} className={cn("flex flex-col gap-2", className)} />;
}

export function TabsList({ className, ...props }: KumoTabs.List.Props) {
  return <KumoTabs.List {...props} className={cn("inline-flex w-full items-center rounded-lg bg-kumo-recessed p-1", className)} />;
}

export function TabsTrigger({ className, ...props }: KumoTabs.Tab.Props) {
  return <KumoTabs.Tab {...props} className={cn("flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium text-kumo-subtle focus-visible:outline-ring data-active:bg-kumo-base data-active:text-kumo-default data-active:shadow-sm", className)} />;
}

export const TabsContent = KumoTabs.Panel;
