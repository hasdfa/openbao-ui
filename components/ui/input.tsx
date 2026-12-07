"use client";

import { inputVariants } from "@cloudflare/kumo/components/input";
import { Input as InputPrimitive } from "@cloudflare/kumo/primitives/input";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

// Labels live in the surrounding forms, including inline table editors.
export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <InputPrimitive
      {...props}
      className={cn(inputVariants({ focusIndicator: true }), "w-full min-w-0 text-sm", className)}
    />
  );
}
