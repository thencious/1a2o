import { expect, it } from "vitest";
import {
  toolContent,
  actionExcerpt,
  promptSections,
  turnOutputRows,
} from "./codex-output-content";
import type { CodexItem } from "./CodexOutput";

const item = { type: "mcpToolCall", id: "i" } satisfies CodexItem;
const image = { type: "image", mimeType: "image/png", data: "AAAA" };
const text = { type: "text", text: "A short log." };

it("keeps rendered output separate from the log, even when they arrive together", () => {
  const saved = {
    type: "image",
    imageRef: { turnId: "t", itemId: "i", index: 0 },
  };
  const { previews, log } = toolContent({
    ...item,
    result: { content: [image, text, saved] },
  });
  expect(previews).toEqual([image, saved]);
  expect(log).toEqual([text]);
});

it("recognizes both dynamic and function-call media without decoding text logs", () => {
  const url = "data:image/png;base64,AAAA";
  expect(
    toolContent({
      ...item,
      type: "dynamicToolCall",
      contentItems: [{ type: "inputImage", imageUrl: url }],
    }).previews,
  ).toEqual([{ type: "image", url }]);
  expect(
    toolContent({
      ...item,
      type: "functionCallOutput",
      output: [
        { type: "input_image", image_url: url },
        { type: "input_text", text: "done" },
      ],
    }).previews,
  ).toEqual([{ type: "image", url }]);
  expect(
    toolContent({ ...item, type: "functionCallOutput", output: "trace" }).log,
  ).toEqual([{ type: "text", text: "trace" }]);
  expect(
    toolContent({
      ...item,
      contentItems: [
        { type: "inputAudio", audioUrl: "data:audio/ogg;base64,YQ==" },
      ],
    }).previews[0].type,
  ).toEqual("audio");
  expect(
    toolContent({
      ...item,
      result: {
        content: [
          { type: "localVideo", path: "D:/work/movie.mp4" },
          { type: "text", text: "Attached file: C:/work/chart.svg" },
        ],
      },
    }).previews,
  ).toHaveLength(2);
});

it("keeps plain logs and deferred command output compact", () => {
  expect(
    toolContent({ ...item, outputRef: { turnId: "t", itemId: "i" } }).previews,
  ).toEqual([]);
  expect(
    toolContent({
      ...item,
      result: {
        content: [text, { type: "text", text: "Reading C:/work/chart.svg" }],
      },
    }).previews,
  ).toEqual([]);
  expect(
    actionExcerpt({
      ...item,
      aggregatedOutput: "first\nsecond\nthird\nfourth\n",
    }),
  ).toBe("fourth");
  expect(
    actionExcerpt({ ...item, aggregatedOutput: "10%\r20%\r30%\r\n" }),
  ).toBe("30%");
  expect(
    actionExcerpt({ ...item, progress: "Building", arguments: { a: 5 } }),
  ).toBe("Building");
  expect(
    actionExcerpt({
      ...item,
      output: [{ type: "input_text", text: "updated" }],
    }),
  ).toBe("updated");
  expect(actionExcerpt({ ...item, command: "one\ntwo\nthree\nfour" })).toBe(
    "one",
  );
});

it("groups every finished activity between messages in order, including failures and summaries", () => {
  const start = { type: "agentMessage", id: "a", text: "Checking the result." };
  const end = { type: "agentMessage", id: "b", text: "I found the issue." };
  const actions = [
    { id: "s", type: "reasoning", summary: ["Check the inputs"] },
    {
      id: "failed-render",
      type: "imageGeneration",
      failure: { message: "No image" },
    },
    { id: "c", type: "commandExecution", command: "run checks" },
    { id: "f", type: "commandExecution", status: "failed", exitCode: 1 },
    { id: "e", type: "fileChange", status: "declined" },
    { id: "x", type: "otherTool", error: { message: "Unavailable" } },
    { id: "r", type: "reasoning", summary: ["Review the result"] },
  ];
  const items = [
    start,
    ...actions.slice(0, 2),
    { id: "empty", type: "reasoning", summary: [] },
    { id: "blank", type: "agentMessage", text: " " },
    ...actions.slice(2),
    end,
  ];
  for (const running of [true, false]) {
    expect(turnOutputRows(items, running)).toEqual([
      { kind: "message", item: start },
      { kind: "completed", items: actions },
      { kind: "message", item: end },
    ]);
  }
});

it("keeps previews outside the group while counting the producing tool just once", () => {
  const before = { id: "a", type: "webSearch" };
  const mixed = { ...item, result: { content: [text, image, image] } };
  const after = { id: "b", type: "fileChange" };
  const rendered = {
    id: "art",
    type: "imageGeneration",
    savedPath: "chart.svg",
  };
  expect(turnOutputRows([before, mixed, after, rendered], false)).toEqual([
    { kind: "completed", items: [before, mixed] },
    { kind: "previews", id: mixed.id, parts: [image, image] },
    { kind: "completed", items: [after] },
    { kind: "message", item: rendered },
  ]);
});

it("keeps the live preview separate until it finishes, then folds it into its neighbors", () => {
  const before = { id: "a", type: "reasoning", summary: ["Check chart"] };
  const live = {
    id: "b",
    type: "commandExecution",
    status: "inProgress",
    streaming: true,
  };
  const after = { id: "c", type: "fileChange", status: "completed" };
  const items = [before, live, after];
  expect(turnOutputRows(items, true)).toEqual([
    { kind: "completed", items: [before] },
    { kind: "running", item: live },
    { kind: "completed", items: [after] },
  ]);
  const finished = [
    before,
    { ...live, streaming: false, status: "interrupted" },
    after,
  ];
  expect(turnOutputRows(finished, true)).toEqual([
    { kind: "completed", items: finished },
  ]);
  expect(turnOutputRows(items, false)).toEqual([{ kind: "completed", items }]);
});

it("gives each sent prompt its own sticky boundary, including follow-ups in a running turn", () => {
  const before = { id: "pre", type: "agentMessage", text: "Restored context" };
  const prompt = { id: "a", type: "userMessage", content: [text] };
  const followup = { id: "b", type: "userMessage", content: [text] };
  const answer = { id: "r", type: "agentMessage", text: "Result" };
  const rows = turnOutputRows([before, prompt, item, followup, answer], true);
  expect(promptSections(rows)).toEqual([
    { output: [{ kind: "message", item: before }] },
    { prompt, output: [{ kind: "completed", items: [item] }] },
    { prompt: followup, output: [{ kind: "message", item: answer }] },
  ]);
});
