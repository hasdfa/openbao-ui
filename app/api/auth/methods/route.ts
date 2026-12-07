import { openbao } from "@/lib/openbao";

export async function GET() {
  try {
    const result = await openbao.publicMounts();
    const methods = Object.entries(result.data.auth ?? {}).map(([path, { type, description }]) => ({
      path, type, description,
    }));
    return Response.json({ methods }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "Could not discover sign-in methods" }, { status: 502 });
  }
}
