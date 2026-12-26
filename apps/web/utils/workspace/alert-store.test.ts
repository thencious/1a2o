import { describe, expect, it } from "vitest";
import { createAlertStore } from "./alert-store";

describe("workspace alerts", () => {
  it("keeps a pending decision visible until its source resolves it", () => {
    const store = createAlertStore();
    const review = {
      id: "review",
      title: "Review a rule",
      requiresResolution: true,
    };
    store.publish("rule", review);
    store.publish("sync", { id: "sync", title: "Offline" });
    store.dismiss(["review", "sync"]);
    expect(store.snapshot().active).toEqual([review]);
    expect(store.snapshot().dismissed.map((n) => n.id)).toEqual(["sync"]);
    store.remove("rule");
    expect(store.snapshot().active).toEqual([]);
  });
  it("counts a shared problem once and preserves other reports when one source leaves", () => {
    const store = createAlertStore();
    const failed = { id: "mail", title: "Not connected" };
    const delayed = {
      id: "sync",
      title: "Catching up",
      variant: "status",
    } as const;
    const warning = {
      id: "contacts",
      title: "Reconnect",
      variant: "warning",
    } as const;
    store.publish("sync", delayed);
    store.publish("contacts", warning);
    store.publish("mailbox", failed);
    store.publish("inbox", failed);
    expect(store.snapshot().active).toEqual([failed, warning, delayed]);
    store.remove("inbox");
    expect(store.snapshot().active).toEqual([failed, warning, delayed]);
  });

  it("keeps a dismissal through polling, updates its recovery action, and alerts on recurrence", () => {
    const store = createAlertStore();
    const offline = { id: "offline", title: "Offline", action: "Retry" };
    const updated = { ...offline, action: "Reconnect" };
    store.publish("mail", offline);
    store.dismiss([offline.id]);
    store.publish("mail", updated);
    store.publish("monitor", updated);
    store.remove("mail");
    expect(store.snapshot()).toEqual({ active: [], dismissed: [updated] });
    store.remove("monitor");
    expect(store.snapshot()).toEqual({ active: [], dismissed: [] });
    store.publish("monitor", offline);
    expect(store.snapshot()).toEqual({ active: [offline], dismissed: [] });
  });

  it("dismisses only the incidents the user saw and drops resolved ones", () => {
    const store = createAlertStore();
    store.publish("first", { id: "a", title: "First" });
    store.publish("second", { id: "b", title: "Second" });
    const seen = store.snapshot().active;
    const newIssue = { id: "c", title: "Third" };
    store.publish("second", newIssue);
    store.dismiss(seen.map(({ id }) => id));
    expect(store.snapshot().active).toEqual([newIssue]);
    expect(store.snapshot().dismissed.map(({ id }) => id)).toEqual(["a"]);
    store.publish("first", { id: "b", title: "Second" });
    expect(store.snapshot().active).toHaveLength(2);
  });

  it("carries details into Settings without a hidden tab's callbacks or stale issues after leaving", () => {
    const store = createAlertStore();
    const problem = {
      id: "mail",
      title: "Offline",
      description: "Out of date",
      action: "Retry",
    };
    store.publish("page", problem);
    store.remove("page", "/one/mail");
    expect(store.snapshot().active).toEqual([
      {
        id: "mail",
        title: "Offline",
        description: "Out of date",
        returnTo: "/one/mail",
      },
    ]);
    store.publish("monitor", { ...problem, title: "Needs sign-in" });
    expect(store.snapshot().active).toEqual([
      { ...problem, title: "Needs sign-in" },
    ]);
    store.remove("monitor");
    store.dismiss(["mail"]);
    expect(store.snapshot().dismissed[0].returnTo).toBe("/one/mail");
    store.clearPaused();
    expect(store.snapshot()).toEqual({ active: [], dismissed: [] });
  });

  it("keeps dismissals when the same source is live again and drops resolved snapshots", () => {
    const store = createAlertStore();
    const problem = { id: "contacts", title: "Refresh failed" };
    store.publish("page", problem);
    store.publish("removed", { id: "other", title: "Resolved" });
    store.dismiss(["contacts"]);
    store.remove("page", "/one/contacts");
    store.remove("removed", "/one/contacts");
    store.publish("page", problem);
    store.clearPaused();
    expect(store.snapshot()).toEqual({ active: [], dismissed: [problem] });
  });
});
