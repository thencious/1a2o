import { describe, expect, it } from "vitest";
import {
  getMockAttachment,
  getMockParsedMessage,
} from "@/__tests__/mocks/email-provider.mock";
import { isCalendarInvitationMessage } from "@/utils/calendar/invitations/detection";

describe("invitation eligibility", () => {
  it("skips sent invitations before making provider requests", () => {
    expect(
      isCalendarInvitationMessage({
        ...getMockParsedMessage(),
        labelIds: ["SENT"],
        isMeetingInvitation: true,
      }),
    ).toBe(false);
  });

  it("rejects excessive calendar attachments even on native meeting messages", () => {
    const attachment = getMockAttachment({
      attachmentId: "attachment",
      filename: "invite.ics",
      mimeType: "text/calendar",
      size: 100,
    });
    expect(
      isCalendarInvitationMessage({
        ...getMockParsedMessage(),
        isMeetingInvitation: true,
        attachments: [attachment, attachment, attachment],
      }),
    ).toBe(false);
  });

  it("shows a request with inline calendar metadata and no downloadable attachment", () => {
    expect(
      isCalendarInvitationMessage({
        ...getMockParsedMessage(),
        isMeetingInvitation: true,
      }),
    ).toBe(true);
  });
});
