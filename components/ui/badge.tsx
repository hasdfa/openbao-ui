import { Badge as KumoBadge } from "@cloudflare/kumo/components/badge";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

const variants = {
  default: "secondary",
  muted: "secondary",
  outline: "outline",
  primary: "primary",
  success: "success",
  warn: "warning",
  danger: "error",
} as const;

export function Badge({ variant = "default", className, children }: {
  variant?: keyof typeof variants;
  className?: string;
  children: ReactNode;
}) {
  return (
    <KumoBadge variant={variants[variant]} className={cn(
      variant === "primary" && "bg-primary/10 text-primary",
      variant === "muted" && "bg-muted text-muted-foreground",
      className,
    )}>{children}</KumoBadge>
  );
}
