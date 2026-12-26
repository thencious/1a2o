import type { ReactNode } from "react";

export type WorkspaceNotice = {
  id: string;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  variant?: "error" | "warning" | "status";
  requiresResolution?: boolean;
};

// Settings can show a retained tab's last report while its effects are paused.
// Never keep or invoke a hidden tab's event handlers.
export type ReportedNotice = WorkspaceNotice & { returnTo?: string };

const priority = { error: 0, warning: 1, status: 2 };

export function createAlertStore() {
  const sources = new Map<string, ReportedNotice>();
  const muted = new Set<string>();
  const listeners = new Set<() => void>();
  let snapshot = {
    active: [] as ReportedNotice[],
    dismissed: [] as ReportedNotice[],
  };
  function update() {
    const byId = new Map<string, ReportedNotice>();
    for (const notice of sources.values()) {
      // A live connection monitor takes precedence over a paused tab.
      if (!notice.returnTo || !byId.has(notice.id)) byId.set(notice.id, notice);
    }
    // A dismissal belongs to this incident. Once every source recovers, a
    // future failure with the same ID must draw attention again.
    for (const id of muted)
      if (!byId.has(id) || byId.get(id)?.requiresResolution) muted.delete(id);
    const active: ReportedNotice[] = [];
    const dismissed: ReportedNotice[] = [];
    for (const notice of byId.values()) {
      (muted.has(notice.id) ? dismissed : active).push(notice);
    }
    active.sort(
      (a, b) => priority[a.variant ?? "error"] - priority[b.variant ?? "error"],
    );
    snapshot = { active, dismissed };
    for (const listener of listeners) listener();
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot: () => snapshot,
    publish(source: string, notice: WorkspaceNotice) {
      sources.set(source, notice);
      update();
    },
    remove(source: string, returnTo?: string) {
      const notice = sources.get(source);
      if (!notice) return;
      if (returnTo) {
        const { id, title, description, variant } = notice;
        sources.set(source, {
          id,
          title,
          variant,
          returnTo,
          requiresResolution: notice.requiresResolution,
          description:
            typeof description === "string" ? description : undefined,
        });
      } else {
        sources.delete(source);
      }
      update();
    },
    clearPaused() {
      let changed = false;
      for (const [source, notice] of sources) {
        if (notice.returnTo) changed = sources.delete(source) || changed;
      }
      if (changed) update();
    },
    dismiss(ids: string[]) {
      for (const id of ids) muted.add(id);
      update();
    },
  };
}
