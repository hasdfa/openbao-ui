// Server-only deployment settings. Do not expose the internal upstream address to clients.
export function hardenedTransport(): boolean {
  switch (process.env.OPENBAO_UI_TRANSPORT ?? "compatibility") {
    case "compatibility": return false;
    case "hardened": return true;
    default: throw new Error("OPENBAO_UI_TRANSPORT must be compatibility or hardened");
  }
}

export function integrationOrigin(): string | null {
  const raw = process.env.OPENBAO_UI_API_URL;
  if (!raw) return null;
  const url = new URL(raw);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      url.pathname !== "/" || url.search || url.hash) {
    throw new Error("OPENBAO_UI_API_URL must be an HTTP(S) origin");
  }
  return url.origin;
}

/** managed: the UI's own project, role and credential conventions.
 *  raw: show OpenBao as it is and create nothing the operator did not name. */
export function invasiveMode(): "managed" | "raw" {
  const mode = process.env.OPENBAO_UI_INVASIVE_MODE ?? "managed";
  if (mode === "managed" || mode === "raw") return mode;
  throw new Error("OPENBAO_UI_INVASIVE_MODE must be managed or raw");
}

/** A 404 for routes that only back managed-mode features, else null. */
export function managedOnly(): Response | null {
  if (invasiveMode() === "managed") return null;
  return Response.json({ errors: ["not available in raw mode"] }, { status: 404 });
}
