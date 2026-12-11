import { NextResponse } from "next/server";
import { mailboxReadRoute } from "@/utils/mail-api/mailbox-read";
import {
  bootstrapRequestSchema,
  bootstrapResultSchema,
} from "@inboxzero/mail-core/protocol/mail-http";
import { sourceFailureResponse } from "@/utils/mail-api/authorization";

export const POST = mailboxReadRoute(
  "mail/v1/bootstrap",
  bootstrapRequestSchema,
  async ({ source, data, requestId, signal }) => {
    const result = await source.beginBootstrap({
      ...data,
      signal,
    });
    if (result.status !== "ok") return sourceFailureResponse(result, requestId);
    return NextResponse.json(
      bootstrapResultSchema.parse({
        protocolVersion: data.protocolVersion,
        requestId,
        ...result.value,
      }),
    );
  },
);
