/** Keep SQLite failures in the same JSON contract as authorization and validation failures. */
export function metadataResponse(operation: () => object): Response {
  try {
    return Response.json(operation());
  } catch {
    return Response.json({ errors: ["UI metadata storage is unavailable"] }, { status: 503 });
  }
}
