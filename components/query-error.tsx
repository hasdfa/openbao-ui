import { Banner } from "@cloudflare/kumo/components/banner";
import { Lock, TriangleAlert } from "lucide-react";

import { BaoError } from "@/lib/bao-client";

/**
 * A failed read, stated as what it is. A 403 must never pass for "nothing
 * here": the operator needs to know the list exists but their token can't see it.
 */
export function QueryError({
  error,
  what,
  className,
}: {
  error: unknown;
  /** What was being read, e.g. "auth methods" → "Your token can't read auth methods here." */
  what: string;
  className?: string;
}) {
  const denied = error instanceof BaoError && error.status === 403;
  const detail =
    error instanceof BaoError ? error.errors.join(", ") : error instanceof Error ? error.message : null;
  const Icon = denied ? Lock : TriangleAlert;
  return (
    <Banner
      role="alert"
      size="sm"
      className={className}
      variant={denied ? "secondary" : "error"}
      icon={<Icon className="size-4" />}
      title={denied ? `Your token can't read ${what} here.` : `Couldn't load ${what}.`}
      description={denied ? "Ask an admin for a policy that grants read or list on it." : detail}
    />
  );
}
