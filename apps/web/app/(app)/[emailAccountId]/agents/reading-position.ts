import { z } from "zod";

// Store only identifiers and coordinates in this window. A separate window
// reading the same conversation has its own place.
export const chatPlace = z.object({
  turn: z.string(),
  depth: z.number().int().positive(),
  top: z.number(),
  gap: z.number(),
  point: z
    .object({ message: z.string(), offset: z.number().int().positive() })
    .optional(),
});
export type ChatPlace = z.infer<typeof chatPlace>;

export const cliPlace = z.object({
  line: z.number().int().nonnegative(),
  gap: z.number().int().nonnegative(),
  offset: z.number().int().nonnegative(),
});
export type CliPlace = z.infer<typeof cliPlace>;

export const editorChoice = z.enum(["cli", "chat"]);
export const expandedPanel = z.string();

export function panelKey(id: string, thread: string) {
  return `${id}:${thread}`;
}

const prefix = "1a2o.agents.reading:";
export function recall<T>(key: string, schema: z.ZodType<T>): T | undefined {
  try {
    const raw = sessionStorage.getItem(prefix + key);
    if (raw) return schema.safeParse(JSON.parse(raw)).data;
  } catch {}
}

export function remember(key: string, value: unknown) {
  try {
    if (value == null) sessionStorage.removeItem(prefix + key);
    else sessionStorage.setItem(prefix + key, JSON.stringify(value));
  } catch {
    // The in-memory viewport continues to work with storage disabled.
  }
}
