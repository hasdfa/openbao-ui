"use client";

import { Button as KumoButton, buttonVariants } from "@cloudflare/kumo/components/button";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

export { buttonVariants };

type ButtonProps = Omit<ComponentProps<"button">, "size"> & {
  variant?: "default" | "outline" | "secondary" | "ghost" | "link" | "destructive";
  size?: "default" | "sm" | "lg" | "icon";
};

export function Button({ variant = "default", size = "default", className, ...props }: ButtonProps) {
  return (
    <KumoButton
      {...props}
      variant={variant === "default" ? "primary" : variant === "link" ? "ghost" : variant}
      size={size === "sm" || size === "lg" ? size : "base"}
      aria-label={props["aria-label"] ?? (size === "icon" ? props.title : undefined)}
      className={cn(
        "text-sm [&_svg]:size-4 [&_svg]:shrink-0",
        variant === "default" && "text-primary-foreground!",
        variant === "link" && "text-primary hover:underline",
        size === "sm" && "h-8 text-xs",
        size === "icon" && "size-9 p-0",
        className,
      )}
    />
  );
}
