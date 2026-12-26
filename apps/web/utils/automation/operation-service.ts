import "server-only";
import { z } from "zod";
import { todoCalendarChoice } from "@/utils/actions/todo.validation";
import type { Logger } from "@/utils/logger";
import { getTodoState } from "@/utils/todo/storage";
import { noteChecklist } from "./checklist";
import { hashId, recordWrittenItems } from "./workspace-store";
import { SafeError } from "@/utils/error";
import { availableFunctions } from "./available-functions";
import {
  privateParameter,
  ruleFunctionAllowed,
  fixedParameter,
} from "./operation-fields";
import { resolveOperationInput } from "./operation-input";
import type { RuleAction, RuleEvent } from "./workspace";

export function functionCatalog(userId: string, logger: Logger) {
  return Object.entries(availableFunctions(userId, logger))
    .filter(([name]) => ruleFunctionAllowed(name))
    .map(([name, action]) => {
      const schema = z.toJSONSchema(action.schema, {
        io: "input",
        unrepresentable: "any",
      });
      const fields = Object.entries(schema.properties ?? {})
        .filter(([key]) => !privateParameter(key))
        .map(([key, schemaField]) => {
          const property = typeof schemaField === "boolean" ? {} : schemaField;
          return {
            key,
            type: typeof property.type === "string" ? property.type : "object",
            options: property.enum?.filter(
              (v): v is string =>
                typeof v === "string" &&
                !(name === "agents.command" && key === "op" && v === "connect"),
            ),
            required:
              !(name === "workspace.mutate" && key === "revision") &&
              (schema.required?.includes(key) ?? false),
            default: property.default,
            format: property.format,
            description: property.description,
          };
        });
      return {
        name,
        domain: action.domain,
        writes: action.writes,
        description: action.description,
        fields,
      };
    });
}
export type RuleFunction = ReturnType<typeof functionCatalog>[number];

export async function runAppFunction(
  userId: string,
  action: RuleAction,
  item: RuleEvent,
  logger: Logger,
  beforeCall?: (kind: "write" | "read") => Promise<void>,
) {
  const operation = action.operation;
  if (!operation || !action.approved)
    throw new SafeError("Review and confirm the app function in Automation.");
  const fn = availableFunctions(userId, logger)[operation.name];
  if (!fn || !ruleFunctionAllowed(operation.name))
    throw new SafeError(
      "This app function is no longer available. Choose another function in Automation.",
    );
  let input: Record<string, unknown>;
  try {
    input = resolveOperationInput(operation.input, item);
  } catch (error) {
    throw new SafeError(
      error instanceof Error ? error.message : "Check the app function inputs.",
    );
  }
  if (Object.keys(input).some(privateParameter))
    throw new SafeError("Set private notification details in Settings.");
  // A connection ticket is for the interactive terminal only. Rule definitions
  // and agent commands must never be supplied by an incoming item or an LLM.
  const raw = JSON.parse(operation.input);
  if (
    Object.keys(input).some(
      (key) => fixedParameter(key) && input[key] !== raw[key],
    )
  )
    throw new SafeError(
      "Choose a fixed operation and workspace in Automation.",
    );
  if (operation.name === "workspace.mutate") {
    if (input.operation === "create" && input.id !== undefined)
      throw new SafeError("Choose Update to change an existing item.");
    if (input.operation !== "create" && !input.id)
      throw new SafeError("Choose the task or note to change.");
    // An item from this trigger already has a revision. For a different
    // workspace, read a fresh one before the same checked single-item write.
    if (
      !Object.hasOwn(input, "revision") &&
      (input.workspace === "tasks" || input.workspace === "notes")
    )
      input.revision = (await getTodoState(userId, input.workspace)).revision;
  }
  if (operation.name === "agents.command") {
    if (input.op === "connect" || JSON.stringify(input) !== JSON.stringify(raw))
      throw new SafeError(
        "Use a fixed agent command or the Send command action with selected context.",
      );
  }
  const properties =
    z.toJSONSchema(fn.schema, { io: "input", unrepresentable: "any" })
      .properties ?? {};
  if (Object.keys(input).some((key) => !Object.hasOwn(properties, key)))
    throw new SafeError(
      `Check the fields in ${operation.name}. A field is not supported.`,
    );
  const parsed = fn.schema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new SafeError(
      `Check ${operation.name} · ${issue.path.join(".") || "inputs"}. ${issue.message}`,
    );
  }
  // An app function can be another spelling of an existing Rules action.
  // Resolve its inputs normally, then use the same action and result contract.
  if (
    operation.name === "tasks.syncCalendar" ||
    operation.name === "tasks.resolveCalendar"
  ) {
    const target = input.taskId;
    if (typeof target !== "string" || !target.trim())
      throw new SafeError("Choose the task to sync.");
    return {
      action: { kind: "tasks.calendar", target } satisfies RuleAction,
      calendarChoice:
        operation.name === "tasks.resolveCalendar"
          ? todoCalendarChoice.omit({ target: true }).parse(parsed.data)
          : undefined,
    };
  }
  await beforeCall?.(fn.writes ? "write" : "read");
  const result = await fn.run(input);
  if (result && typeof result === "object" && "unconfirmedRequestId" in result)
    throw new SafeError(
      "Delivery could not be confirmed. Check the destination before retrying.",
    );
  if (
    result &&
    typeof result === "object" &&
    (("error" in result && result.error) ||
      ("success" in result && result.success === false))
  )
    throw new SafeError(
      `${operation.name} did not complete. Check the destination before retrying.`,
    );
  if (
    fn.writes &&
    result &&
    typeof result === "object" &&
    "id" in result &&
    typeof result.id === "string"
  ) {
    const id = result.id;
    if (operation.name === "calendars.saveEvent") {
      const key = JSON.stringify([input.connectionId, input.calendarId]);
      const version =
        "etag" in result && typeof result.etag === "string"
          ? result.etag
          : undefined;
      await recordWrittenItems(userId, "calendars", {
        [hashId(hashId(key, id))]: version ? `etag:${version}` : "created",
      });
    }
    if (
      operation.name === "workspace.mutate" ||
      operation.name === "workspace.copy"
    ) {
      const domain = "workspace" in result ? result.workspace : input.workspace;
      if ((domain === "tasks" || domain === "notes") && "revision" in result) {
        const state = await getTodoState(userId, domain);
        const item = state.tasks.find((t) => t.id === id);
        if (item && state.revision === result.revision) {
          const at = Number((item.deadline as { at?: number } | undefined)?.at);
          const start = Number.isFinite(at)
            ? new Date(at).toISOString()
            : undefined;
          const changes: Record<string, string> = {
            [hashId(id)]: hashId(
              item.title,
              domain === "notes" ? item.notes : start,
            ),
          };
          const owners: Record<string, string> = {};
          if (domain === "notes") {
            for (const line of noteChecklist(id, item.notes)) {
              const key = hashId(hashId(...line.key));
              changes[key] = hashId(line.text);
              owners[key] = hashId(id);
            }
          }
          await recordWrittenItems(
            userId,
            domain,
            changes,
            domain === "notes" ? owners : undefined,
          );
        }
      }
    }
  }
  return { value: result ?? { success: true }, writes: fn.writes };
}
