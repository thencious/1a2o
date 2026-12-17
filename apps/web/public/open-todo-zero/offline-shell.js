(() => {
  const frame = document.getElementById("workspace");
  const tabs = ["tasks", "notes"];
  function openWorkspace(name) {
    for (const tab of tabs)
      document
        .getElementById(tab)
        .setAttribute("aria-pressed", String(tab === name));
    frame.title = name === "notes" ? "Notes" : "Tasks";
    frame.src = `${name === "notes" ? "notes.html" : "index.html"}?offline=1`;
  }
  for (const tab of tabs)
    document.getElementById(tab).onclick = () => openWorkspace(tab);
  openWorkspace(/\/notes\/?$/.test(location.pathname) ? "notes" : "tasks");
  // Hydrate both local copies after pairing, even before either tab is visited.
  async function hydrate(workspace) {
    const { key, dirty, baseline, revision } =
      window.WorkspaceRuntime.storage[workspace];
    try {
      const requestedRevision = localStorage.getItem(revision);
      const response = await fetch(
        `/api/user/todo/state?workspace=${workspace}`,
        { cache: "no-store", signal: AbortSignal.timeout(5000) },
      );
      if (!response.ok) return;
      const remote = await response.json();
      const { mergeWorkspaceItems } = await import("./workspace-data.mjs");
      if (localStorage.getItem(revision) !== requestedRevision) return;
      const local = JSON.parse(localStorage.getItem(key) || "[]"),
        base = JSON.parse(localStorage.getItem(baseline) || "[]");
      const merged = mergeWorkspaceItems(base, local, remote.tasks);
      localStorage.setItem(key, JSON.stringify(merged));
      localStorage.setItem(baseline, JSON.stringify(remote.tasks));
      localStorage.setItem(revision, remote.revision);
      if (JSON.stringify(merged) !== JSON.stringify(remote.tasks))
        localStorage.setItem(dirty, "true");
      if (
        frame.contentWindow?.location.pathname.endsWith(
          workspace === "notes" ? "/notes.html" : "/index.html",
        )
      )
        frame.contentWindow.dispatchEvent(
          new CustomEvent(
            workspace === "notes" ? "zenro-notes-merge" : "zenro-tasks-merge",
            { detail: merged },
          ),
        );
    } catch {}
  }
  hydrate("tasks");
  hydrate("notes");
  window.Onea2oCloud?.hydrateAll();
})();
