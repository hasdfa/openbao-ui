import { loginNamespace } from "@/lib/login-namespace";
import { openbao } from "@/lib/openbao";

export async function GET(req: Request) {
  const namespace = loginNamespace(req.headers.get("x-vault-namespace") ?? "");
  if (namespace === null) return Response.json({ error: "Invalid namespace path" }, { status: 400 });
  try {
    const result = await openbao.publicMounts(namespace);
    const methods = Object.entries(result.data.auth ?? {}).map(([path, { type, description }]) => ({
      path, type, description,
    }));
    return Response.json({ methods }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "Could not discover sign-in methods" }, { status: 502 });
  }
}
