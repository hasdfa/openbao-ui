import { requestOrigin } from "@/lib/request-origin";

export function isCrossSiteRequest(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return true;
  const origin = req.headers.get("origin");
  if (origin !== null) {
    try {
      return origin !== requestOrigin(req);
    } catch {
      return true;
    }
  }
  return !site && req.headers.has("cookie");
}
