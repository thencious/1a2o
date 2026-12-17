import "server-only";
import { randomUUID } from "node:crypto";
import { SafeError } from "@/utils/error";
import { boundTrigger, normalizeText } from "./activation";
import { finishRun, getWorkflows, hashId, reserveRun } from "./workspace-store";
import { inlineCommand, type ActionKind, type RuleAction } from "./workspace";

export async function commandConfig(
  userId: string,
  command: string,
  expected: ActionKind,
) {
  const config = await getWorkflows(userId, "messages");
  const rule = config.rules.find(
    (r) =>
      boundTrigger(r.trigger) &&
      r.command &&
      normalizeText(r.command) === normalizeText(command),
  );
  if (
    !rule?.enabled ||
    !inlineCommand(rule) ||
    rule.actions[0]?.kind !== expected
  )
    throw new SafeError(
      "This command changed or was turned off. Check Messages in Rules.",
    );
  return { rule, action: rule.actions[0] };
}

export async function runConfiguredCommand<T>(
  userId: string,
  command: string,
  expected: ActionKind,
  run: (options: RuleAction) => Promise<T>,
) {
  const { rule, action } = await commandConfig(userId, command, expected);
  const id = hashId(randomUUID());
  await reserveRun(userId, {
    source: "messages",
    name: rule.name,
    title: command,
    id,
    action: action.kind,
    status: "running",
    at: Date.now(),
  });
  try {
    const value = await run(action);
    await finishRun(userId, id, { status: "done" });
    return value;
  } catch (e) {
    await finishRun(userId, id, {
      status: "failed",
      detail: e instanceof SafeError ? e.message : "The command failed.",
    });
    throw e;
  }
}
