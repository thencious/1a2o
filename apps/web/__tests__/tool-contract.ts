export function serializeToolContract(toolInstance: {
  description?: unknown;
  inputSchema?: unknown;
}) {
  return [
    typeof toolInstance.description === "string"
      ? toolInstance.description
      : undefined,
    ...collectSchemaDescriptions(toolInstance.inputSchema),
  ]
    .filter(Boolean)
    .join("\n");
}

function collectSchemaDescriptions(schema: unknown): string[] {
  if (!schema || typeof schema !== "object") return [];

  const schemaObject = schema as {
    description?: string;
    def?: {
      shape?: Record<string, unknown>;
      innerType?: unknown;
      element?: unknown;
      in?: unknown;
      out?: unknown;
      options?: unknown[];
    };
  };
  const descriptions = schemaObject.description
    ? [schemaObject.description]
    : [];
  const def = schemaObject.def;

  if (def?.shape) {
    for (const value of Object.values(def.shape)) {
      descriptions.push(...collectSchemaDescriptions(value));
    }
  }

  for (const value of [def?.innerType, def?.element, def?.in, def?.out]) {
    descriptions.push(...collectSchemaDescriptions(value));
  }

  for (const option of def?.options ?? []) {
    descriptions.push(...collectSchemaDescriptions(option));
  }

  return descriptions;
}
