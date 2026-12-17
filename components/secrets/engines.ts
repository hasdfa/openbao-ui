import { Box, Database, KeyRound, Lock, ScrollText, Settings, Terminal, Users } from "lucide-react";

import { secretsHref } from "@/lib/secrets-href";

export const SUPPORTED = new Set([
  "kv", "generic", "transit", "pki", "ssh", "database", "cubbyhole", "identity", "system",
]);

// In a child namespace OpenBao reports its built-ins as ns_cubbyhole, ns_identity, ns_system.
export const engineType = (type: string) =>
  type === "ns_cubbyhole" || type === "ns_identity" || type === "ns_system" ? type.slice(3) : type;

export const isKv = (type: string) => type === "kv" || type === "generic";

export function destinationFor(type: string, name: string) {
  if (type === "identity") return "/access/identity";
  if (type === "system") return "/operations";
  return secretsHref(name);
}

export function engineMeta(type: string) {
  switch (type) {
    case "kv":
    case "generic":
      return { icon: KeyRound, blurb: "Key/value secrets" };
    case "transit":
      return { icon: Lock, blurb: "Encryption as a service" };
    case "pki":
      return { icon: ScrollText, blurb: "Certificate authority" };
    case "ssh":
      return { icon: Terminal, blurb: "SSH certificates" };
    case "database":
      return { icon: Database, blurb: "Dynamic database credentials" };
    case "cubbyhole":
      return { icon: Box, blurb: "Per-token private storage" };
    case "identity":
      return { icon: Users, blurb: "Entities & groups → Access" };
    case "system":
      return { icon: Settings, blurb: "System backend → Operations" };
    default:
      return { icon: Database, blurb: "—" };
  }
}
