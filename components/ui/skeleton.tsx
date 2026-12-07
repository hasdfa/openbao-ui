import { SkeletonLine } from "@cloudflare/kumo/components/loader";

export function Skeleton({ className }: { className?: string }) {
  return <SkeletonLine className={className} minWidth={100} maxWidth={100} minDuration={1.5} maxDuration={1.5} minDelay={0} maxDelay={0} />;
}
