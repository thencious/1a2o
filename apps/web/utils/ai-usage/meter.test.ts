import { describe, it, expect, vi } from "vitest";
import { meteredResponse, readCounters, responseMeter } from "./meter.mjs";

describe("provider metering", () => {
  it("uses the actual charge once, excluding upstream and cached charges", () => {
    const result = readCounters({
      model: "vendor/exact",
      usage: {
        cost: 0.003,
        cost_details: { upstream_inference_cost: 5 },
        prompt_tokens: 22,
        completion_tokens: 6,
        total_tokens: 28,
        prompt_tokens_details: { cached_tokens: 12 },
        completion_tokens_details: { reasoning_tokens: 2 },
      },
    });
    expect(result).toEqual({
      model: "vendor/exact",
      input: 22,
      output: 6,
      total: 28,
      cached: 12,
      reasoning: 2,
      cost: 0.003,
    });
    expect(
      readCounters({
        usage: { cost: -4, total_tokens: "12", input_tokens: Number.NaN },
      }),
    ).toEqual({});
    expect(readCounters({ usage: { cost: 0 } })).toEqual({ cost: 0 });
  });
  it("passes arbitrary partial stream chunks through unchanged, without storing generated text", async () => {
    const meter = vi.fn();
    const raw =
      ': hello\r\ndata: {"choices":[{"delta":{"content":"Private 🧡"}}]}\r\n\r\ndata: {"model":"actual","usage":{"cost":0.2,"prompt_tokens":7,"completion_tokens":11}}\n\ndata: [DONE]\n\n';
    const bytes = new TextEncoder().encode(raw);
    const stream = new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 3)
          controller.enqueue(bytes.slice(i, i + 3));
        controller.close();
      },
    });
    const response = meteredResponse(
      new Response(stream, {
        headers: { "content-type": "text/event-stream; charset=utf-8" },
      }),
      meter,
    );
    expect(await response.text()).toBe(raw);
    expect(meter).toHaveBeenCalledOnce();
    expect(meter.mock.calls[0][0]).toEqual({
      model: "actual",
      cost: 0.2,
      input: 7,
      output: 11,
      total: 18,
      done: true,
    });
  });
  it("measures ChatGPT terminal responses and distinguishes missing cost and early cancellation", async () => {
    const source =
      'data: {"type":"response.completed","response":{"model":"gpt","output":"private","usage":{"total_tokens":19,"input_tokens":14,"output_tokens":5,"input_tokens_details":{"cached_tokens":7}}}}';
    const meter = responseMeter(true);
    meter.write(new TextEncoder().encode(source));
    expect(meter.end()).toEqual({
      model: "gpt",
      input: 14,
      output: 5,
      total: 19,
      cached: 7,
      done: true,
    });
    const done = vi.fn();
    const response = meteredResponse(
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode("data: {}\\n"));
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      ),
      done,
    );
    const reader = response.body!.getReader();
    await reader.read();
    await reader.cancel();
    expect(done).toHaveBeenCalledWith({ failed: true });
  });
  it("preserves error responses and decodes normal JSON, including explicit failures", async () => {
    const done = vi.fn();
    const data = { usage: { cost: 0, total_tokens: 200 }, answer: "private" };
    expect(await meteredResponse(Response.json(data), done).json()).toEqual(
      data,
    );
    expect(done).toHaveBeenCalledWith({ cost: 0, total: 200 });
    const original = Response.json(
      { error: "not authorized" },
      { status: 401 },
    );
    expect(meteredResponse(original, done)).toBe(original);
    expect(done).toHaveBeenCalledTimes(2);
    expect(
      readCounters({
        type: "response.failed",
        response: { error: { message: "test" } },
      }),
    ).toEqual({ failed: true });
  });
});
