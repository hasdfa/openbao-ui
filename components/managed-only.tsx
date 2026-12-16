import { EyeOff } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { invasiveMode } from "@/lib/transport";

/** Layout for pages behind managed-mode features. Raw mode explains why the page is absent. */
export default function ManagedOnly({ children }: { children: React.ReactNode }) {
  if (invasiveMode() === "managed") return children;
  return (
    <EmptyState
      icon={EyeOff}
      title="Not available in raw mode"
      description="This page belongs to managed mode. This UI runs in raw mode and shows OpenBao as it is. An operator can set OPENBAO_UI_INVASIVE_MODE=managed to turn it on."
    />
  );
}
