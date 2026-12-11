import type { MailHttpRequestFn } from "./backend-adapter";

export async function readMailHttpResponse(
  response: Response,
  accept?: "json" | "bytes",
): ReturnType<MailHttpRequestFn> {
  if (accept === "bytes" && response.ok) {
    const sizeHeader = response.headers.get("content-length");
    return {
      status: response.status,
      json: null,
      bytes: iterableFromStream(response.body),
      sizeBytes:
        sizeHeader && /^\d+$/.test(sizeHeader) ? Number(sizeHeader) : null,
    };
  }
  const json = await response.json().catch(() => null);
  return { status: response.status, json };
}

async function* iterableFromStream(stream: ReadableStream<Uint8Array> | null) {
  if (!stream) return;
  const reader = stream.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      if (value) yield value;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
