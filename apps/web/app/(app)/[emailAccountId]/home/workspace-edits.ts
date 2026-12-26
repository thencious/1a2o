import { useEffect } from "react";

export function useWorkspaceChanges(
  workspace: "notes" | "tasks",
  refresh: () => unknown,
) {
  useEffect(() => {
    const key =
      workspace === "notes"
        ? "zenro.notes.dirty"
        : "open-inbox-zero.todo.dirty";
    const channel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("zenro-note-task-transfer")
        : null;
    if (channel)
      channel.onmessage = (event) => {
        if (event.data?.workspace === workspace) refresh();
      };
    function onSaved(event: StorageEvent) {
      if (event.key === key && !event.newValue) refresh();
    }
    window.addEventListener("storage", onSaved);
    return () => {
      channel?.close();
      window.removeEventListener("storage", onSaved);
    };
  }, [workspace, refresh]);
}

export function notifyWorkspace(workspace: "notes" | "tasks") {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel("zenro-note-task-transfer");
  channel.postMessage({ workspace });
  channel.close();
}
