import type { DatabaseSync } from "node:sqlite";
import type { Counters } from "./meter.mjs";
import type { UsageType } from "./metrics";
export function routerDatabase(root: string, apiKey: string): string;
export function routerType(
  model: string,
  explicit?: boolean,
): "free" | "openrouter";
export type EventInput = {
  feature: string;
  model: string;
  type: UsageType;
  requestedModel?: string | null;
  counted?: boolean;
  outcome?: string;
  status?: number | null;
  items?: number | null;
  key?: string | null;
};
export type Ledger = {
  db: DatabaseSync;
  start(input: EventInput, now?: number): number;
  finish(
    id: number,
    outcome: string,
    status: number | null,
    duration: number | null,
    details?: Counters & { category?: string | null; provider?: string | null },
  ): void;
  close(): void;
};
export function openLedger(path: string): Ledger;
