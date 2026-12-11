import { NextResponse } from "next/server";
import { mailboxReadRoute } from "@/utils/mail-api/mailbox-read";
import {
  enumerationRequestSchema,
  enumerationResultSchema,
} from "@inboxzero/mail-core/protocol/mail-http";
import { sourceFailureResponse } from "@/utils/mail-api/authorization";

export const POST = mailboxReadRoute(
  "mail/v1/enumeration",
  enumerationRequestSchema,
  async ({ source, data, requestId, signal }) => {
    const result = await source.enumerate({
      ...data,
      signal,
    });
    if (result.status === "reset_required") {
      return NextResponse.json(result, { status: 409 });
    }
    if (result.status !== "ok") {
      return sourceFailureResponse(result, requestId);
    }
    return NextResponse.json(
      enumerationResultSchema.parse({
        protocolVersion: data.protocolVersion,
        requestId,
        bootstrapId: result.value.bootstrapId,
        scopeId: result.value.scopeId,
        changes: result.value.changes,
        requiredHydration: result.value.requiredHydration,
        bodies: result.value.bodies,
        nextPage: result.value.nextPage,
        catchUpFrom: result.value.catchUpFrom,
      }),
    );
  },
);
