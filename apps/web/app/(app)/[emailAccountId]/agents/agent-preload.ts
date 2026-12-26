import type { AgentPanel, AgentsState } from "@/utils/agents/types";

export type AgentPreparation = Promise<AgentPanel | undefined>;

// The desktop host can publish a new CLI before the caller receives its ID.
// Track reservations across the whole read, including rapid close/reopen and
// a response that was already in flight when the picker opened.
export class AgentPreloads {
  private readonly pending = new Set<AgentPreparation>();
  private readonly reads = new Set<Set<AgentPreparation>>();

  start(create: () => Promise<AgentPanel>): AgentPreparation {
    // Preparation is optional. A failed start must not disable saved agents.
    const preparation = create().catch(() => undefined);
    this.pending.add(preparation);
    for (const read of this.reads) read.add(preparation);
    return preparation;
  }

  async read(load: () => Promise<AgentsState>) {
    const pending = new Set(this.pending);
    this.reads.add(pending);
    try {
      const state = await load();
      if (!pending.size) return state;
      const reserved = await Promise.all(pending);
      const ids = new Set(reserved.map((panel) => panel?.id));
      return {
        ...state,
        panels: state.panels.filter((panel) => !ids.has(panel.id)),
      };
    } finally {
      this.reads.delete(pending);
    }
  }

  release(preparation: AgentPreparation) {
    this.pending.delete(preparation);
  }

  commit(
    preparation: AgentPreparation | null,
    state: AgentsState | undefined,
    panel: AgentPanel,
  ) {
    if (preparation) this.pending.delete(preparation);
    const panels = state?.panels.filter((other) => other.id !== panel.id) ?? [];
    return { ...(state ?? { tasks: [] }), panels: [...panels, panel] };
  }

  async discard(
    preparation: AgentPreparation,
    remove: (id: string) => Promise<unknown>,
  ) {
    try {
      const panel = await preparation;
      if (panel) await remove(panel.id);
    } finally {
      this.pending.delete(preparation);
    }
  }
}
