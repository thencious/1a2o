import { NextResponse } from "next/server";
import { mailboxReadRoute } from "@/utils/mail-api/mailbox-read";
import {
  scopesRequestSchema,
  scopesResultSchema,
} from "@inboxzero/mail-core/protocol/mail-http";
import { sourceFailureResponse } from "@/utils/mail-api/authorization";

export const POST = mailboxReadRoute(
  "mail/v1/scopes",
  scopesRequestSchema,
  async ({ source, data, requestId, signal }) => {
    const result = await source.discoverScopes({
      ...data,
      signal,
    });
    if (result.status !== "ok") return sourceFailureResponse(result, requestId);
    return NextResponse.json(
      scopesResultSchema.parse({
        protocolVersion: data.protocolVersion,
        requestId,
        ...result.value,
      }),
    );
  },
);
