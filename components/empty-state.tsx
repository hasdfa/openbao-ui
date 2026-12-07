import * as React from "react";
import { Empty } from "@cloudflare/kumo/components/empty";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ElementType;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <Empty title={title} description={description} icon={Icon && <Icon className="size-5" />} contents={action} className={className} />
  );
}
