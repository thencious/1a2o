import { expect, it } from "vitest";
import {
  repairImportedHint,
  terminalDraftSignature,
  splitLegacyDraft,
} from "./conversation-drafts";

it("removes only the terminal hint previously imported into a saved draft", async () => {
  const hint = "Ask Codex to do anything";
  const signature = await terminalDraftSignature(hint);
  expect(await repairImportedHint(hint, signature)).toBe("");
  expect(await repairImportedHint("My message\n" + hint, signature)).toBe(
    "My message",
  );
  expect(await repairImportedHint(hint)).toBe(hint);
  expect(await repairImportedHint(hint + " tomorrow", signature)).toBe(
    hint + " tomorrow",
  );
  expect(
    await repairImportedHint(
      hint,
      await terminalDraftSignature("some other input"),
    ),
  ).toBe(hint);
});

it("recovers the signed corrected prompt from a duplicate with CLI wrapping", async () => {
  const earlier =
    "in agents when no upcoming five-hour reset\nis available use the weekly reset tim for\ndefault.";
  const latest =
    "in agents when no upcoming five-hour reset is available use the weekly reset time for default.";
  const text = earlier + "\n" + latest;
  const signature = await terminalDraftSignature(latest);
  expect(await splitLegacyDraft(text, signature)).toEqual({ earlier, latest });
  expect(await splitLegacyDraft(text)).toBeUndefined();
  expect(
    await splitLegacyDraft("Another instruction\n" + latest, signature),
  ).toBeUndefined();
});
