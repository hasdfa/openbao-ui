/** Keep storage failures in the same JSON contract as authorization and validation failures. */
export async function metadataResponse(operation: () => object | Promise<object>): Promise<Response> {
  try {
    return Response.json(await operation());
  } catch {
    return Response.json({ errors: ["UI metadata storage is unavailable"] }, { status: 503 });
  }
}
