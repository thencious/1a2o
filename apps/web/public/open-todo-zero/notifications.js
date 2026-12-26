(() => {
  const configKey = "still.alerts.v1";
  let config = { topic: "" };
  try {
    const saved = localStorage.getItem(configKey);
    if (saved) config = JSON.parse(saved);
  } catch {}
  const statusListeners = new Set();
  let status = "";
  const setStatus = (s) => {
    status = s;
    statusListeners.forEach((fn) => fn(s));
  };
  const token = () => {
    if (window.InboxTodoHost) return "";
    try {
      return sessionStorage.getItem("still.ntfy.token") || "";
    } catch {
      return "";
    }
  };
  async function configure(topic, accessToken) {
    if (window.InboxTodoHost) {
      await InboxTodoHost.configureNtfy(topic, accessToken);
      config = { topic };
      localStorage.setItem(configKey, JSON.stringify(config));
      setStatus("ntfy saved securely. Background scheduling enabled.");
      return;
    }
    if (topic) {
      const url = new URL(topic);
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        !/^\/[\w-]+\/?$/.test(url.pathname)
      )
        throw new Error("Use an HTTPS ntfy topic URL.");
      topic = url.origin + url.pathname.replace(/\/$/, "");
    }
    config = { topic };
    localStorage.setItem(configKey, JSON.stringify(config));
    sessionStorage.setItem("still.ntfy.token", accessToken || "");
    setStatus(topic ? "ntfy configured. Scheduling alerts…" : "ntfy disabled.");
  }
  const alerts = (task) => {
    if (task.completedAt) return [];
    return (window.InboxTodoHost?.signals?.() || []).filter(
      (signal) =>
        signal.kind === "remind" &&
        signal.taskId === task.id &&
        signal.due === (task.deadline?.at ?? null),
    );
  };
  async function sync(tasks, _save) {
    if (window.InboxTodoHost) {
      try {
        const result = await InboxTodoHost.syncReminders();
        if (result)
          setStatus(
            result.configured
              ? result.errors?.[0] ||
                  `${result.queued} ntfy alerts queued. Background scheduler active.${result.waiting ? ` ${result.waiting} waiting for the scheduling window.` : ""}`
              : "ntfy not configured.",
          );
      } catch (error) {
        setStatus(error.message || "Background reminder check will retry.");
      }
      return;
    }
    if (window.StillCloud) {
      StillCloud.save(tasks);
      return;
    }
  }
  const seenKey = "still.timer.receipts.v1";
  function tick(tasks, _save, toast) {
    const signals = window.InboxTodoHost?.signals?.();
    if (!signals?.length) return;
    let seen;
    try {
      seen = new Set(JSON.parse(localStorage.getItem(seenKey) || "[]"));
    } catch {
      seen = new Set();
    }
    for (const task of tasks) {
      for (const signal of alerts(task)) {
        if (seen.has(signal.id) || Date.now() < signal.at) continue;
        seen.add(signal.id);
        localStorage.setItem(seenKey, JSON.stringify([...seen].slice(-1000)));
        const body = [
          task.estimatedSeconds &&
            `About ${Math.ceil(task.estimatedSeconds / 60)} min of work left.`,
          signal.due && `Due ${new Date(signal.due).toLocaleString()}.`,
        ]
          .filter(Boolean)
          .join(" ");
        if (
          !window.InboxTodoHost?.windowsNotifications &&
          "Notification" in window &&
          Notification.permission === "granted"
        ) {
          try {
            const notice = new Notification(`Time to start: ${task.title}`, {
              body,
              tag: `still-${signal.id}`,
            });
            notice.onclick = () => {
              window.focus();
              notice.close();
            };
          } catch {}
        }
        toast(`Time to start: ${task.title}`);
      }
    }
  }
  async function enable() {
    if (window.InboxTodoHost?.windowsNotifications)
      return "Windows task alerts are enabled through 1a2o, including while this window is closed.";
    if (!("Notification" in window))
      return "Browser notifications are not supported here.";
    const permission = await Notification.requestPermission();
    return permission === "granted"
      ? "Browser alerts enabled while the app is open."
      : `Browser alerts are ${permission}. In-app alerts still work.`;
  }
  window.StillAlerts = {
    configure,
    sync,
    tick,
    enable,
    topic: () => window.InboxTodoHost?.ntfyTopic?.() ?? config.topic ?? "",
    token,
    status: () => status,
    onStatus: (fn) => statusListeners.add(fn),
    serverStatus: setStatus,
  };
})();
