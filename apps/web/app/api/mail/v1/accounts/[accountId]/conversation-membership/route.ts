import { NextResponse } from "next/server";
import { mailboxReadRoute } from "@/utils/mail-api/mailbox-read";
import {
  conversationMembershipRequestSchema,
  conversationMembershipResultSchema,
} from "@inboxzero/mail-core/protocol/mail-http";
import { sourceFailureResponse } from "@/utils/mail-api/authorization";

export const POST = mailboxReadRoute(
  "mail/v1/conversation-membership",
  conversationMembershipRequestSchema,
  async ({ source, data, requestId, signal }) => {
    const result = await source.readConversationMembership({
      ...data,
      signal,
    });
    if (result.status !== "ok") {
      return sourceFailureResponse(result, requestId);
    }
    return NextResponse.json(
      conversationMembershipResultSchema.parse({
        protocolVersion: data.protocolVersion,
        requestId,
        ...result.value,
      }),
    );
  },
);
