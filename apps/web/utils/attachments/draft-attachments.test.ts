import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockDeep } from "vitest-mock-extended";
import { createTestLogger, getEmailAccount } from "@/__tests__/helpers";
import type { AttachmentSource } from "@/generated/prisma/client";
import prisma from "@/utils/__mocks__/prisma";
import { createDriveProviderWithRefresh } from "@/utils/drive/provider";
import { selectDraftAttachmentsForRule } from "./draft-attachments";

vi.mock("@/utils/prisma");
vi.mock("@/utils/premium/server", () => ({
  checkHasAccess: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/utils/drive/provider", () => ({
  createDriveProviderWithRefresh: vi.fn(),
}));
vi.mock("@/utils/llms/use-cases", async (original) => ({
  ...(await original<typeof import("@/utils/llms/use-cases")>()),
  getModelForUseCase: () => {
    throw new Error("Attachment model unavailable");
  },
}));

const input = {
  emailAccount: getEmailAccount(),
  ruleId: "rule-1",
  emailContent: "Please send the annual report.",
  logger: createTestLogger(),
};

describe("draft attachment lookups", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createDriveProviderWithRefresh).mockRejectedValue(
      new Error("Drive unavailable"),
    );
  });

  it("keeps fresh documents local and lets a draft continue without an attachment model", async () => {
    const source = {
      ...mockDeep<AttachmentSource>({
        id: "source",
        driveConnectionId: "files",
        sourcePath: "reports",
      }),
      driveConnection: { id: "files" },
      documents: [
        {
          id: "recent",
          fileId: "annual",
          name: "annual.pdf",
          summary: "Annual report",
          metadata: null,
          indexedAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    };
    prisma.attachmentSource.findMany.mockResolvedValue([source]);
    await expect(selectDraftAttachmentsForRule(input)).resolves.toEqual({
      selectedAttachments: [],
      attachmentContext: null,
    });
    expect(createDriveProviderWithRefresh).not.toHaveBeenCalled();
  });

  it("shares access across folders in one draft and retries in the next", async () => {
    const sources = ["one", "two"].map((id) => ({
      ...mockDeep<AttachmentSource>({ id, driveConnectionId: "files" }),
      driveConnection: { id: "files" },
      documents: [],
    }));
    prisma.attachmentSource.findMany.mockResolvedValue(sources);
    await expect(selectDraftAttachmentsForRule(input)).resolves.toEqual({
      selectedAttachments: [],
      attachmentContext: null,
    });
    expect(createDriveProviderWithRefresh).toHaveBeenCalledTimes(1);
    await selectDraftAttachmentsForRule(input);
    expect(createDriveProviderWithRefresh).toHaveBeenCalledTimes(2);
  });
});
