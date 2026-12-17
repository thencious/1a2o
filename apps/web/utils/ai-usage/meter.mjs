// Only extract provider counters. In particular, never retain message bodies,
// tool arguments, arbitrary metadata or a raw error response.
export function readCounters(data, into = {}) {
  if (!data || typeof data !== "object") return into;
  const result = data.response ?? data;
  if (
    typeof result?.model === "string" &&
    /^[a-z0-9_:.+/-]{1,160}$/i.test(result.model)
  )
    into.model = result.model;
  const usage = result?.usage ?? data.x_groq?.usage;
  if (usage && typeof usage === "object") {
    const input = validCount(usage.input_tokens ?? usage.prompt_tokens);
    const output = validCount(usage.output_tokens ?? usage.completion_tokens);
    const total =
      validCount(usage.total_tokens) ??
      (input != null && output != null ? input + output : undefined);
    const cached = validCount(
      usage.input_tokens_details?.cached_tokens ??
        usage.prompt_tokens_details?.cached_tokens ??
        usage.cached_input_tokens,
    );
    const reasoning = validCount(
      usage.output_tokens_details?.reasoning_tokens ??
        usage.completion_tokens_details?.reasoning_tokens ??
        usage.reasoning_output_tokens,
    );
    for (const [key, value] of Object.entries({
      input,
      output,
      total,
      cached,
      reasoning,
    })) {
      if (value != null) into[key] = value;
    }
    // Upstream inference cost and local price estimates are not user charges.
    if (
      typeof usage.cost === "number" &&
      Number.isFinite(usage.cost) &&
      usage.cost >= 0
    )
      into.cost = usage.cost;
  }
  if (
    data.type === "response.failed" ||
    data.type === "error" ||
    data.error ||
    (Array.isArray(data.choices) &&
      data.choices.some((c) => c?.error || c?.finish_reason === "error"))
  )
    into.failed = true;
  if (data.type === "response.incomplete") into.incomplete = true;
  return into;
}

function validCount(n) {
  return Number.isSafeInteger(n) && n >= 0 ? n : undefined;
}

export function responseMeter(streaming) {
  const counters = {};
  const decoder = new TextDecoder();
  let rest = "",
    skip = false;
  function inspect(raw) {
    let text = raw;
    if (streaming) {
      if (!text.startsWith("data:")) return;
      text = text.slice(5).trimStart();
      if (text.startsWith("[DONE]")) {
        counters.done = true;
        return;
      }
    }
    try {
      const data = JSON.parse(text);
      readCounters(data, counters);
      if (
        data.type === "response.completed" ||
        data.type === "response.incomplete" ||
        data.type === "response.failed"
      )
        counters.done = true;
    } catch {
      /* A malformed payload is for the caller to handle. */
    }
  }
  function feed(text) {
    if (!streaming) {
      if (!skip && rest.length + text.length <= 8_388_608) rest += text;
      else {
        rest = "";
        skip = true;
      }
      return;
    }
    let index = 0;
    for (;;) {
      const end = text.indexOf("\n", index);
      const part = text.slice(index, end === -1 ? undefined : end);
      if (rest.length + part.length > 2_097_152) {
        rest = "";
        skip = true;
      }
      if (!skip) rest += part;
      if (end === -1) break;
      if (!skip) inspect(rest);
      rest = "";
      skip = false;
      index = end + 1;
    }
  }
  return {
    counters,
    write(chunk) {
      feed(decoder.decode(chunk, { stream: true }));
    },
    end() {
      feed(decoder.decode());
      if (rest && !skip) inspect(rest);
      rest = "";
      return counters;
    },
  };
}

// Read as the SDK reads, with no clone, second network request, or waiting for
// a completed response before returning the first streamed token.
export function meteredResponse(response, finish) {
  let finished = false;
  const streaming =
    response.headers.get("content-type")?.includes("text/event-stream") ??
    false;
  const meter = responseMeter(streaming);
  function end(interrupted = false) {
    if (finished) return;
    finished = true;
    const counters = meter.end();
    if (interrupted && !counters.done) counters.failed = true;
    finish(counters);
  }
  if (!response.body || !response.ok) {
    end();
    return response;
  }
  const reader = response.body.getReader();
  const body = new ReadableStream({
    async pull(controller) {
      try {
        const chunk = await reader.read();
        if (chunk.done) {
          end();
          controller.close();
          return;
        }
        meter.write(chunk.value);
        controller.enqueue(chunk.value);
      } catch (error) {
        end(true);
        controller.error(error);
      }
    },
    cancel(reason) {
      end(true);
      return reader.cancel(reason);
    },
  });
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
