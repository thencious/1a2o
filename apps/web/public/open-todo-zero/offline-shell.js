(() => {
  const frame = document.getElementById("workspace");
  const agents = document.getElementById("offline-agents");
  if (agents && navigator.userAgent.includes("1a2o-PhoneAgents/1"))
    agents.hidden = false;
  const tabs = ["tasks", "notes"];
  function openWorkspace(name) {
    for (const tab of tabs)
      document
        .getElementById(tab)
        .setAttribute("aria-pressed", String(tab === name));
    frame.title = name === "notes" ? "Notes" : "Tasks";
    frame.src = `${name === "notes" ? "notes.html" : "index.html"}?offline=1`;
  }
  async function preload(workspace) {
    const { revision } = window.WorkspaceRuntime.storage[workspace];
    try {
      const before = localStorage.getItem(revision);
      const snapshot = await window.WorkspaceRuntime.fetchSnapshot(
        workspace,
        AbortSignal.timeout(5000),
      );
      if (localStorage.getItem(revision) === before)
        window.WorkspaceRuntime.seedCleanCopy(workspace, snapshot);
    } catch {
      // Offline or out of storage. Keep the existing device copy.
    }
  }
  if (new URLSearchParams(location.search).has("preload")) {
    // Android warms both caches without mounting a second editing session.
    frame.remove();
    for (const tab of tabs) preload(tab);
    return;
  }
  for (const tab of tabs)
    document.getElementById(tab).onclick = () => openWorkspace(tab);
  openWorkspace(/\/notes\/?$/.test(location.pathname) ? "notes" : "tasks");
})();
