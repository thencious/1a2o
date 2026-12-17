import { NextResponse } from "next/server";
import { withAuth } from "@/utils/middleware";
import { initializeContactDirectory } from "@/utils/contacts/refresh";

export const maxDuration = 300;
export const GET = withAuth("messages/contacts", async (request) => {
  const data = await initializeContactDirectory(request.auth.userId);
  return NextResponse.json(data, {
    headers: { "Cache-Control": "private, no-store" },
  });
});
export type GetContactsResponse = Awaited<
  ReturnType<typeof initializeContactDirectory>
>;
