import { describe, it, vi, expect, beforeEach } from "vitest";
import { replyLabelsFromRules, replyLabelFor } from "./label-mapping";
import { trackAppliedLabel } from "./track-label";
import { getMockMessage } from "@/__tests__/helpers";
import { getLabelsFromDb } from "./label-helpers";
import { updateThreadTrackers } from "./handle-conversation-status";

vi.mock("./label-helpers", () => ({
  getLabelsFromDb: vi.fn(),
}));
vi.mock("./handle-conversation-status", () => ({
  updateThreadTrackers: vi.fn(),
}));
const mapping = replyLabelsFromRules([
  {
    systemType: "TO_REPLY",
    actions: [{ type: "LABEL", label: "Waiting for me", labelId: "a" }],
  },
  {
    systemType: "FYI",
    actions: [{ type: "LABEL", label: "Read later", labelId: null }],
  },
  {
    systemType: "MARKETING",
    actions: [{ type: "LABEL", label: "Marketing", labelId: "b" }],
  },
  {
    systemType: null,
    actions: [{ type: "LABEL", label: "To Reply", labelId: "c" }],
  },
]);
const input = {
  emailAccountId: "one",
  message: getMockMessage({ id: "m", threadId: "t" }),
  replyLabels: mapping,
};
beforeEach(() => {
  vi.clearAllMocks();
});
describe("reply tracking after a label write", () => {
  it("follows an existing label id even when it was renamed and reuses the mailbox data", async () => {
    await trackAppliedLabel({ ...input, label: "Renamed", labelId: "a" });
    expect(getLabelsFromDb).not.toHaveBeenCalled();
    expect(updateThreadTrackers).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        emailAccountId: "one",
        threadId: "t",
        messageId: "m",
        status: "TO_REPLY",
      }),
    );
  });
  it("uses the same mailbox mapping for unrelated rule sources that apply the same label by name", async () => {
    vi.mocked(getLabelsFromDb).mockResolvedValueOnce(mapping);
    await trackAppliedLabel({
      ...input,
      replyLabels: undefined,
      label: "Read later",
    });
    expect(getLabelsFromDb).toHaveBeenCalledExactlyOnceWith("one");
    expect(updateThreadTrackers).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ status: "FYI" }),
    );
  });
  it("ignores Marketing, lookalikes, old default names and different IDs", async () => {
    for (const label of [
      "Marketing",
      "Waiting for me too",
      "To Reply",
      "FYI",
      "Other",
    ])
      await trackAppliedLabel({ ...input, label });
    await trackAppliedLabel({
      ...input,
      label: "Waiting for me",
      labelId: "b",
    });
    expect(updateThreadTrackers).not.toHaveBeenCalled();
    expect(replyLabelFor(mapping, "Waiting for me")).toBe("TO_REPLY");
  });
});
