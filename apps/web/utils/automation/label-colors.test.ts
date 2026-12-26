import { describe, expect, it } from "vitest";
import {
  labelColorId,
  mergeLabelColors,
  planLabelColors,
  type LabelColors,
  type LabelEdits,
} from "./label-colors";
import type { RuleAction } from "./workspace";

const invoice = { kind: "mail.label", label: "Invoice" } as const;
const chat = { kind: "messages.label", label: "Invoice" } as const;
const event = { kind: "calendars.label", label: "Invoice" } as const;
const mailId = labelColorId("mail", "Invoice");
const chatId = labelColorId("messages", "Invoice");

function edit(
  actions: RuleAction[],
  changes: LabelEdits,
  saved: LabelColors = {},
  existing: RuleAction[] = [],
) {
  return planLabelColors(actions, [{ actions: existing }], saved, changes, [
    "green",
    "red",
    "yellow",
  ]);
}

describe("label colors", () => {
  it("previews and saves the same first color, independent of the rule that creates the label", () => {
    const first = edit([invoice], {});
    const saved = mergeLabelColors({}, first.updates);
    expect(first.preview[mailId]).toBe("green");
    expect(saved[mailId]).toBe(first.preview[mailId]);
    const again = edit(
      [chat, { ...invoice, target: "another-account", label: "  INVOICE  " }],
      {},
      saved,
    );
    expect(again.preview[mailId]).toBe(saved[mailId]);
    expect(again.preview[chatId]).toBe("green");
    expect(again.updates).toHaveLength(1);
    expect(mergeLabelColors(saved, again.updates)[mailId]).toBe(saved[mailId]);
  });
  it("shares by destination tab and normalized label, keeping identically named labels on other tabs independent", () => {
    const actions: RuleAction[] = [
      event,
      { ...invoice, label: "  Ｉnvoice " },
      { ...invoice, exclusiveGroup: "All", target: "b" },
      chat,
    ];
    const original = structuredClone(actions);
    const { updates } = edit(
      actions,
      { [mailId]: "#398ccb", [chatId]: "purple" },
      {},
      actions,
    );
    expect(updates).toHaveLength(2);
    expect(mergeLabelColors({}, updates)).toEqual({
      [mailId]: "#398ccb",
      [chatId]: "purple",
    });
    expect(actions).toEqual(original);
  });
  it("preserves existing labels, including the built-ins, until explicitly changed", () => {
    const business = { ...chat, label: "Business" };
    const receipt = { ...invoice, label: "Receipt" };
    expect(edit([business, receipt, event], {}, {}, [event]).updates).toEqual(
      [],
    );
    const id = labelColorId("messages", "Business");
    const { updates } = edit([business], { [id]: "red" });
    expect(mergeLabelColors({}, updates)).toEqual({ [id]: "red" });
  });
  it("restores the original appearance without rolling another random color", () => {
    const saved = { [mailId]: "orange" as const };
    const reset = edit([invoice], { [mailId]: null }, saved);
    expect(reset.preview[mailId]).toBeUndefined();
    expect(mergeLabelColors(saved, reset.updates)).toEqual({});
    expect(edit([invoice], { [mailId]: null }).updates).toHaveLength(0);
  });
  it("discards changes for removed, renamed and incomplete actions", () => {
    const changes = { [mailId]: "orange" as const };
    expect(
      edit(
        [{ kind: "mail.archive" }, { kind: "messages.label", label: "  " }],
        changes,
      ).updates,
    ).toEqual([]);
    const { updates } = edit([{ ...invoice, label: "Budget" }], changes);
    expect(mergeLabelColors({}, updates)).toEqual({
      [labelColorId("mail", "Budget")]: "green",
    });
  });
  it("never replaces a saved choice with a racing automatic assignment or an unrelated form submission", () => {
    const { updates } = edit([invoice, chat], { [chatId]: "cyan" });
    const saved = {
      [mailId]: "red" as const,
      [labelColorId("calendars", "Review")]: "orange" as const,
    };
    expect(mergeLabelColors(saved, updates)).toEqual({
      ...saved,
      [chatId]: "cyan",
    });
    expect(edit([invoice], { [mailId]: "red" }, saved).updates).toHaveLength(0);
  });
});
