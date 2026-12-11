import { readMailHttpResponse } from "@inboxzero/mail-core/protocol/fetch-response";
import type { MailHttpRequestFn } from "@inboxzero/mail-core/protocol/backend-adapter";
import { EMAIL_ACCOUNT_HEADER } from "@/utils/config";

export function createMailHttpRequest(accountId: string): MailHttpRequestFn {
  return async ({ method, path, body, signal, accept }) => {
    const encoded = encodeRequestBody(body);
    const response = await fetch(path, {
      method,
      signal,
      credentials: "include",
      headers: {
        accept:
          accept === "bytes" ? "application/octet-stream" : "application/json",
        [EMAIL_ACCOUNT_HEADER]: accountId,
        ...encoded.headers,
      },
      body: encoded.body,
    });
    return readMailHttpResponse(response, accept);
  };
}

function encodeRequestBody(body: unknown): {
  headers: Record<string, string>;
  body?: BodyInit;
} {
  if (body === undefined) return { headers: {} };
  return {
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}
