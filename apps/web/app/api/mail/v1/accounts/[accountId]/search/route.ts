import { NextResponse } from "next/server";
import { mailboxReadRoute } from "@/utils/mail-api/mailbox-read";
import {
  searchRequestSchema,
  searchResultSchema,
  mailHttpErrorResponse,
} from "@inboxzero/mail-core/protocol/mail-http";
import { sourceFailureResponse } from "@/utils/mail-api/authorization";

export const POST = mailboxReadRoute(
  "mail/v1/search",
  searchRequestSchema,
  async ({ source, data, requestId, signal }) => {
    const result = await source.search({
      ...data,
      signal,
    });
    if ("status" in result && result.status === "unsupported") {
      return NextResponse.json(
        mailHttpErrorResponse({
          requestId,
          code: "unsupported",
          retryable: false,
        }),
        { status: 422 },
      );
    }
    if (result.status !== "ok") return sourceFailureResponse(result, requestId);
    return NextResponse.json(
      searchResultSchema.parse({
        protocolVersion: data.protocolVersion,
        requestId,
        ...result.value,
      }),
    );
  },
);
