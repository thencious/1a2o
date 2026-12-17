import { vi } from "vitest";
import type { OperationState } from "@inboxzero/mail-core/operations";
import type { QueryHandle } from "@inboxzero/mail-core/queries";

export function createHandle(initial?: Partial<OperationState>) {
  let listener: (() => void) | undefined;
  let data: OperationState | null = initial ? operationState(initial) : null;
  return {
    getSnapshot: () => ({
      status: data ? "ready" : "loading",
      revision: null,
      data,
      refreshing: false,
      error: null,
    }),
    subscribe: vi.fn((next: () => void) => {
      listener = next;
      return () => {
        listener = undefined;
      };
    }),
    close: vi.fn<() => void>(),
    set(next) {
      data = operationState(next);
      listener?.();
    },
  } satisfies QueryHandle<OperationState> & {
    set(next: Partial<OperationState>): void;
  };
}

function operationState(partial: Partial<OperationState>): OperationState {
  return {
    key: { accountId: "account", operationId: "mutation" },
    status: "queued",
    authority: "backend",
    attempts: 0,
    nextAttemptAtMs: null,
    error: null,
    ...partial,
  };
}
