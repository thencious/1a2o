// Opt in with RUN_AI_TESTS and the port of a local OpenAI-compatible model.
// Never fall back to the user's provider or reuse a saved account's credentials.
const port = Number(process.env.RULE_LIBRARY_EVAL_PORT);
export const localModelEnabled =
  process.env.RUN_AI_TESTS === "true" &&
  Number.isInteger(port) &&
  port > 0 &&
  port <= 65_535;

export async function localRuleCompletion(
  _user: string,
  _url: string,
  options: RequestInit,
) {
  if (!localModelEnabled)
    throw new Error("Set the local model port to run this evaluation.");
  const { messages, response_format, max_tokens } = JSON.parse(
    String(options.body),
  );
  const key = process.env.RULES_TEST_SESSION;
  return fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
    method: "POST",
    redirect: "error",
    signal: options.signal,
    headers: {
      "Content-Type": "application/json",
      ...(key && { Authorization: `Bearer ${key}` }),
    },
    body: JSON.stringify({
      model: process.env.RULE_LIBRARY_EVAL_MODEL || "1a2o-eval",
      seed: 6411,
      temperature: 0,
      messages,
      response_format,
      max_tokens,
    }),
  });
}
