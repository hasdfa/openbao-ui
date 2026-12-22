/** Keep storage failures in the same JSON contract as authorization and validation failures. */
export async function metadataResponse(operation: () => object | Promise<object>): Promise<Response> {
  try {
    return Response.json(await operation());
  } catch (error) {
    // The caller gets a generic message; the reason is for the operator.
    console.error("UI metadata:", error instanceof Error ? error.message : error);
    return Response.json({ errors: ["UI metadata storage is unavailable"] }, { status: 503 });
  }
}
