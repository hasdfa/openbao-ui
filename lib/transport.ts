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
