import type { z } from "zod";

// UI, Chat and Rules share the same typed service boundary. Each entry point
// registers only the functions its own caller is allowed to discover.
export type AppFunction = {
  domain: string;
  description: string;
  writes: boolean;
  schema: z.ZodType;
  run: (input: unknown) => Promise<unknown>;
};
export function registerFunctions(
  registry: Record<string, AppFunction> = Object.create(null),
) {
  function add<T extends z.ZodType>(
    name: string,
    domain: string,
    description: string,
    writes: boolean,
    schema: T,
    run: (input: z.output<T>) => Promise<unknown>,
  ) {
    registry[name] = {
      domain,
      description,
      writes,
      schema,
      run: (input) => run(schema.parse(input)),
    };
  }
  return { registry, add };
}
