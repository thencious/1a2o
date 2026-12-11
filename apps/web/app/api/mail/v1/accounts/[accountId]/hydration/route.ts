import { NextResponse } from "next/server";
import { mailboxReadRoute } from "@/utils/mail-api/mailbox-read";
import {
  hydrationRequestSchema,
  hydrationResultSchema,
} from "@inboxzero/mail-core/protocol/mail-http";
import { sourceFailureResponse } from "@/utils/mail-api/authorization";

export const POST = mailboxReadRoute(
  "mail/v1/hydration",
  hydrationRequestSchema,
  async ({ source, data, requestId, signal }) => {
    const result = await source.hydrate({
      ...data,
      signal,
    });
    if (result.status !== "ok") {
      return sourceFailureResponse(result, requestId);
    }
    return NextResponse.json(
      hydrationResultSchema.parse({
        protocolVersion: data.protocolVersion,
        requestId,
        ...result.value,
      }),
    );
  },
);
