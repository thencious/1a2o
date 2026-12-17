import { afterEach, describe, expect, it, vi } from "vitest";
import { command } from "./agent-command";
import { SchedulePrompt } from "./schedule-prompt";

vi.mock("./agent-command", () => ({ command: vi.fn() }));
const target = { id: "agent", taskId: "test" };
const send = vi.mocked(command);
afterEach(() => {
  vi.useRealTimers();
  send.mockReset();
});

describe("scheduled prompt editing", () => {
  it("keeps the latest text when the first editor unmounts during a save", async () => {
    let finish: () => void = () => {};
    const first = new Promise<void>((resolve) => {
      finish = resolve;
    });
    send.mockImplementation(async (input) => {
      if (input.settings?.message === "one") await first;
      return { ok: true };
    });
    const draft = new SchedulePrompt(target, async () => {});
    draft.begin();
    draft.update("one");
    const closing = draft.end();
    draft.begin();
    draft.update("two");
    finish();
    await closing;
    expect(draft.snapshot().text).toBe("two");
    await draft.end();
    const calls = send.mock.calls.map(([input]) => input);
    expect(
      calls
        .filter((c) => c.op === "edit_schedule")
        .map((c) => c.settings?.message),
    ).toEqual(["one", "two"]);
    expect(calls.at(-1)).toMatchObject({ op: "editing", active: false });
    expect(draft.snapshot()).toEqual({});
  });
  it("shares pending save failures with the submit handler and keeps a retryable draft", async () => {
    send
      .mockRejectedValueOnce(new Error("Unavailable"))
      .mockResolvedValue({ ok: true });
    const draft = new SchedulePrompt(target, async () => {});
    draft.update("Unsent");
    const saving = draft.flush();
    const submitting = draft.flush();
    await expect(saving).rejects.toThrow("Unavailable");
    await expect(submitting).rejects.toThrow("Unavailable");
    expect(draft.snapshot()).toEqual({ text: "Unsent", error: "Unavailable" });
    await draft.flush();
    expect(draft.snapshot()).toEqual({});
    expect(send).toHaveBeenCalledTimes(2);
  });
  it("coalesces rapid steps with prompt text and keeps the newest model through a pending save", async () => {
    let release = () => {};
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    send
      .mockImplementationOnce(async () => {
        await blocked;
        return { ok: true };
      })
      .mockResolvedValue({ ok: true });
    const prompt = new SchedulePrompt(target, async () => {});
    prompt.update("Keep my prompt");
    prompt.choose({ model: "a", effort: "low" });
    const saving = prompt.flush();
    prompt.choose({ model: "b", effort: "medium" });
    prompt.choose({ model: "b", effort: "high" });
    release();
    await saving;
    expect(prompt.snapshot()).toMatchObject({
      text: "Keep my prompt",
      choice: { model: "b", effort: "high" },
    });
    await prompt.end();
    expect(send.mock.calls.map(([request]) => request.settings)).toEqual([
      { model: "a", effort: "low", message: "Keep my prompt" },
      { model: "b", effort: "high", message: "Keep my prompt" },
    ]);
    expect(prompt.snapshot()).toEqual({});
  });
  it("editing a setting by itself never replaces the scheduled text", async () => {
    send.mockResolvedValue({ ok: true });
    const prompt = new SchedulePrompt(target, async () => {});
    prompt.choose({ model: "", effort: "medium" });
    await prompt.end();
    expect(send).toHaveBeenCalledExactlyOnceWith({
      ...target,
      op: "edit_schedule",
      settings: { model: "", effort: "medium" },
    });
  });
  it("renews an active edit and releases it without scheduling an immediate send", async () => {
    vi.useFakeTimers();
    send.mockResolvedValue({ ok: true });
    const draft = new SchedulePrompt(target, async () => {});
    draft.begin();
    draft.begin();
    await vi.advanceTimersByTimeAsync(31_000);
    await draft.end();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(send.mock.calls.map(([input]) => [input.op, input.active])).toEqual([
      ["editing", true],
      ["editing", true],
      ["editing", false],
    ]);
  });
});
