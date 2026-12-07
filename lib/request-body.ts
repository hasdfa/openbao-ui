/** Bound the stream itself: Content-Length is optional and may describe compressed bytes. */
export async function readBoundedBody(message: Request | Response, limit: number) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = message.body?.getReader();
  if (reader) {
    try {
      if (Number(message.headers.get("content-length")) > limit) {
        void reader.cancel().catch(() => {});
        throw new BodyTooLargeError();
      }
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
          void reader.cancel().catch(() => {});
          throw new BodyTooLargeError();
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
  }
  return Buffer.concat(chunks, size);
}

export class BodyTooLargeError extends Error {}

export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function readJsonObject(req: Request, limit: number) {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(await readBoundedBody(req, limit)));
    if (isJsonObject(value)) return value;
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      return Response.json({ errors: ["request body too large"] }, { status: 413 });
    }
  }
  return Response.json({ errors: ["expected a JSON object"] }, { status: 400 });
}
