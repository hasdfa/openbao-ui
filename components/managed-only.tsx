import { notFound } from "next/navigation";

import { invasiveMode } from "@/lib/transport";

/** Layout for pages behind managed-mode features: raw mode has no such page. */
export default function ManagedOnly({ children }: { children: React.ReactNode }) {
  if (invasiveMode() === "raw") notFound();
  return children;
}
