import { NextResponse } from "next/server";
import { mailboxReadRoute } from "@/utils/mail-api/mailbox-read";
import {
  changesRequestSchema,
  changesResultSchema,
} from "@inboxzero/mail-core/protocol/mail-http";

export const POST = mailboxReadRoute(
  "mail/v1/changes",
  changesRequestSchema,
  async ({ source, data, requestId, signal }) => {
    const result = await source.readChanges({
      ...data,
      signal,
    });
    return NextResponse.json(
      changesResultSchema.parse({
        ...result,
        protocolVersion: data.protocolVersion,
        requestId,
      }),
    );
  },
);
