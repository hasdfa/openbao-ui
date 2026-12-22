import { exportDatabase } from "@/lib/db";
import { isCrossSiteRequest } from "@/lib/csrf";
import { openbao, OpenBaoRequestError } from "@/lib/openbao";
import { getToken } from "@/lib/session";
import { externalStoreUrl } from "@/lib/ui-store";

// Whoever may take a Raft snapshot (every secret, encrypted) may also copy the UI
// metadata, so a backup job needs no extra grant.
const SNAPSHOT_PATH = "sys/storage/raft/snapshot";
const ALLOWED = new Set(["read", "sudo", "root"]);

const deny = (status: number, error: string) => Response.json({ errors: [error] }, { status });

/**
 * POST /ui2/api/ui-db/export: a consistent copy of ui.db for backups.
 * Send `X-Vault-Token` (automation), or use the session cookie from the same site.
 */
export async function POST(req: Request) {
  const header = req.headers.get("x-vault-token")?.trim();
  if (!header && isCrossSiteRequest(req)) return deny(403, "cross-site request");
  const token = header || (await getToken());
  if (!token) return deny(401, "not authenticated");

  let tokenIsValid = false;
  try {
    // ui.db holds metadata for every namespace, so only root-namespace tokens qualify.
    const self = await openbao.lookupSelf(token);
    tokenIsValid = true;
    if (self.data.namespace_path) return deny(403, "forbidden: requires a root-namespace token");
    const caps = await openbao.capabilitiesSelf(token, [SNAPSHOT_PATH]);
    const granted = (caps.data?.[SNAPSHOT_PATH] as string[] | undefined) ?? caps.data?.capabilities ?? [];
    if (!granted.some((cap) => ALLOWED.has(cap))) {
      return deny(403, `forbidden: requires read on ${SNAPSHOT_PATH}`);
    }
  } catch (error) {
    // A failed lookup-self means the token itself is bad, not that a grant is missing.
    if (!tokenIsValid && error instanceof OpenBaoRequestError && [401, 403].includes(error.status)) {
      return deny(401, "invalid token");
    }
    if (error instanceof OpenBaoRequestError && [400, 401, 403, 404].includes(error.status)) {
      return deny(403, "forbidden");
    }
    return deny(502, "could not check permission");
  }

  if (externalStoreUrl()) {
    return deny(409, "UI_DB_URL is set: back up that database with its own tools");
  }

  let body: Buffer;
  try {
    body = exportDatabase();
  } catch {
    return deny(503, "could not export the UI database");
  }
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/vnd.sqlite3",
      "Content-Disposition": 'attachment; filename="ui.db"',
      "Cache-Control": "no-store",
    },
  });
}
