import { mailHttpErrorResponse } from "@inboxzero/mail-core/protocol/mail-http";
import { NextResponse } from "next/server";
import {
  accountMismatchResponse,
  bodyAccountMismatchResponse,
  mailRequestId,
  unsupportedVersionResponse,
} from "@/utils/mail-api/authorization";
import { createEmailProviderMailboxSource } from "@/utils/mail-api/source";
import { withEmailProvider } from "@/utils/middleware";

type MailboxRead<T> = {
  data: T;
  requestId: string;
  source: ReturnType<typeof createEmailProviderMailboxSource>;
  signal: AbortSignal;
};

export function mailboxReadRoute<T>(
  scope: string,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  read: (input: MailboxRead<T>) => Promise<Response>,
) {
  return withEmailProvider(scope, async (request, context) => {
    const { accountId } = await context.params;
    const body = await request.json().catch(() => null);
    const requestId = mailRequestId(
      request,
      typeof body?.requestId === "string" ? body : undefined,
    );
    const mismatch = accountMismatchResponse(request, accountId, requestId);
    if (mismatch) return mismatch;
    const version = unsupportedVersionResponse(
      requestId,
      body?.protocolVersion,
    );
    if (version) return version;
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        mailHttpErrorResponse({ requestId, code: "invalid", retryable: false }),
        { status: 400 },
      );
    }
    const bodyMismatch = bodyAccountMismatchResponse(
      accountId,
      parsed.data,
      requestId,
    );
    if (bodyMismatch) return bodyMismatch;
    const source = createEmailProviderMailboxSource({
      provider: request.emailProvider,
      accountId,
    });
    return read({
      data: parsed.data,
      requestId,
      source,
      signal: request.signal,
    });
  });
}
