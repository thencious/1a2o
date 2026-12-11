import { NextResponse } from "next/server";
import { mailboxReadRoute } from "@/utils/mail-api/mailbox-read";
import {
  changesBatchRequestSchema,
  changesBatchResultSchema,
} from "@inboxzero/mail-core/protocol/mail-http";

export const POST = mailboxReadRoute(
  "mail/v1/changes-batch",
  changesBatchRequestSchema,
  async ({ source, data, requestId, signal }) => {
    const results = await source.readChangesBatch({
      ...data,
      signal,
    });
    const { protocolVersion } = data;
    return NextResponse.json(
      changesBatchResultSchema.parse({
        protocolVersion,
        requestId,
        results: results.map((result, index) => ({
          ...result,
          protocolVersion,
          requestId: data.reads[index]?.requestId ?? requestId,
        })),
      }),
    );
  },
);
