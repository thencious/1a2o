(() => {
  if (window.Onea2oCloud) return;
  const connectionKey = "1a2o.cloud.connection.v1";
  const definitions = window.WorkspaceRuntime.storage;
  let connection = stored(connectionKey, null),
    initializing = null,
    hostFeed,
    hostStatus,
    hostSeen = 0,
    direct,
    checking;
  const revisionHints = new Map(),
    rerun = new Set(),
    failures = new Map();
  const workspaces = Object.keys(definitions);
  if (connection && !/^[a-f0-9]{64}$/.test(connection.deviceId || "")) {
    connection = null;
    localStorage.removeItem(connectionKey);
  }
  if (document.querySelector("iframe[data-workspace-editor]")) {
    // Only the mounted editor owns the socket. Android's preload frame
    // caches a grant without running a second copy of either editor.
    if (new URLSearchParams(location.search).has("preload"))
      refreshConnection();
    return;
  }
  const active = new Map(),
    timers = new Map(),
    statuses = new Map();
  const channel =
    typeof BroadcastChannel !== "undefined"
      ? new BroadcastChannel("1a2o-cloud-changes")
      : null;
  const currentWorkspace = () =>
    location.pathname.endsWith("/notes.html")
      ? "notes"
      : document.getElementById("inbox-todo-bootstrap")
        ? JSON.parse(
            document.getElementById("inbox-todo-bootstrap").textContent,
          ).workspace || "tasks"
        : null;
  function stored(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
    } catch {
      return fallback;
    }
  }
  function save(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }
  function setConnection(next) {
    if (JSON.stringify(next) === JSON.stringify(connection)) return;
    stopDirect();
    revisionHints.clear();
    connection = next;
    if (next) save(connectionKey, next);
    else localStorage.removeItem(connectionKey);
  }
  function metaKey(workspace) {
    return connection
      ? `1a2o.cloud.meta:${connection.namespace}:${workspace}`
      : null;
  }
  const items = (workspace) => stored(definitions[workspace].key, []);
  function displayStatus(workspace, fallback) {
    const status = statuses.get(workspace);
    if (
      status?.state === "synced" &&
      JSON.stringify(items(workspace)) === status.payload
    )
      return "Saved on device and in private cloud";
    if (connection && status?.state === "revoked")
      return "Saved on device - reconnect private cloud";
    if (connection && status?.state === "pending")
      return "Saved on device - cloud sync pending";
    return fallback;
  }
  function report(workspace, state, payload) {
    statuses.set(workspace, { state, payload, at: Date.now() });
    window.dispatchEvent(
      new CustomEvent("onea2o-cloud-status", { detail: { workspace, state } }),
    );
    const element = document.getElementById("storage-status");
    if (element && currentWorkspace() === workspace)
      element.textContent = displayStatus(
        workspace,
        state === "synced"
          ? "Saved on device and in private cloud"
          : "Saved on device - cloud sync will retry",
      );
  }
  async function refreshConnection() {
    if (initializing) return initializing;
    initializing = (async () => {
      try {
        const response = await fetch("/api/user/todo/sync/connection", {
          cache: "no-store",
          credentials: "same-origin",
          signal: AbortSignal.timeout(5000),
        });
        if (response.status === 401 || response.status === 403) {
          setConnection(null);
          return null;
        }
        if (!response.ok) return connection;
        const data = await response.json();
        if (!data.enabled) {
          setConnection(null);
          return null;
        }
        const url = new URL(data.url);
        if (
          url.protocol !== "https:" ||
          url.pathname !== "/" ||
          url.search ||
          url.hash ||
          url.username ||
          url.password ||
          !/^[a-f0-9]{64}$/.test(data.key) ||
          !/^[a-f0-9]{64}$/.test(data.token) ||
          !/^[a-f0-9]{64}$/.test(data.deviceId || "")
        )
          throw new Error("Invalid private cloud connection");
        setConnection({
          url: url.origin,
          namespace: data.namespace,
          key: data.key,
          token: data.token,
          deviceId: data.deviceId,
          events: data.events === true,
        });
        return connection;
      } catch {
        return connection;
      } finally {
        initializing = null;
      }
    })();
    return initializing;
  }
  async function requestCloud(target, path, init, known) {
    const response = await fetch(target.url + path, {
      ...init,
      mode: "cors",
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${target.token}`,
        "Content-Type": "application/json",
        ...(known ? { "If-None-Match": `"${known}"` } : {}),
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 401 || response.status === 403)
      throw Object.assign(new Error("Device cloud access was revoked"), {
        revoked: true,
      });
    const data = response.status === 304 ? null : await response.json();
    return { response, data };
  }
  function emit(workspace, value) {
    window.dispatchEvent(
      new CustomEvent("onea2o-cloud-merge", {
        detail: { workspace, items: structuredClone(value) },
      }),
    );
    channel?.postMessage({ workspace });
  }
  function scheduleAll() {
    for (const workspace of workspaces) schedule(workspace, 0);
  }
  function stopDirect() {
    direct?.socket?.close();
    direct = undefined;
  }
  function stopHost() {
    hostFeed?.close();
    hostFeed = undefined;
    hostStatus = undefined;
    hostSeen = 0;
  }
  function watchHost() {
    stopDirect();
    if (hostFeed || !window.EventSource) return;
    const feed = new EventSource("/api/user/todo/sync?watch=1");
    hostFeed = feed;
    feed.addEventListener("alive", () => {
      if (feed === hostFeed) hostSeen = Date.now();
    });
    feed.onmessage = ({ data }) => {
      if (feed !== hostFeed) return;
      const status = JSON.parse(data);
      if (!status.running || status.origin !== connection?.url) {
        stopHost();
        scheduleAll();
        return;
      }
      const previous = hostStatus;
      hostStatus = status;
      hostSeen = Date.now();
      for (const workspace of workspaces) {
        const update = status.workspaces?.[workspace];
        if (!update) continue;
        if (update.revision !== previous?.workspaces?.[workspace]?.revision) {
          window.dispatchEvent(
            new CustomEvent("onea2o-host-revision", {
              detail: { workspace, revision: update.revision },
            }),
          );
        }
        if (
          !previous ||
          update.revision !== previous.workspaces?.[workspace]?.revision ||
          update.pending !== previous.workspaces?.[workspace]?.pending
        )
          schedule(workspace, 200);
      }
    };
    feed.onerror = () => {
      if (feed !== hostFeed) return;
      stopHost();
      for (const workspace of workspaces) schedule(workspace, 1500);
    };
  }
  async function watchDirect(target) {
    if (!target.events || target !== connection) return;
    if (direct?.target === target && direct.socket) return;
    stopHost();
    stopDirect();
    const session = { target };
    direct = session;
    const [{ changesURL, syncProtocol, watchRevisions }, { documentId }] =
      await Promise.all([
        import("./sync-events.mjs"),
        import("./browser-cloud-crypto.mjs"),
      ]);
    const byDoc = new Map(
      await Promise.all(
        workspaces.map(async (workspace) => [
          await documentId(target.namespace, workspace),
          workspace,
        ]),
      ),
    );
    if (session !== direct) return;
    session.socket = watchRevisions({
      connect: () =>
        new WebSocket(changesURL(target.url), [
          syncProtocol,
          `access.${target.token}`,
        ]),
      ready: scheduleAll,
      change: ({ doc, rev }) => {
        const workspace = byDoc.get(doc);
        if (!workspace || stored(metaKey(workspace), null)?.revision === rev)
          return;
        revisionHints.set(workspace, rev);
        schedule(workspace, 80);
      },
      revoked: () => {
        session.revoked = true;
        for (const workspace of workspaces) report(workspace, "revoked");
      },
    });
  }
  function getStatus() {
    if (checking) return checking;
    checking = fetch("/api/user/todo/sync", {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    })
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null)
      .finally(() => {
        checking = null;
      });
    return checking;
  }
  async function backendOwnsSync(workspace) {
    try {
      const status = await getStatus();
      if (status?.enabled === false) {
        stopHost();
        setConnection(null);
        return true;
      }
      if (
        status?.enabled &&
        status.origin &&
        (status.origin !== connection?.url ||
          !!status.live !== !!connection?.events)
      ) {
        await refreshConnection();
        // Never write to an old origin after a confirmed PC account switch.
        if (
          status.origin !== connection?.url ||
          !!status.live !== !!connection?.events
        ) {
          report(workspace, "pending");
          schedule(workspace, 15_000);
          return true;
        }
      }
      if (
        !status?.enabled ||
        !(
          status.running ??
          (status.checkedAt && Date.now() - status.checkedAt < 45_000)
        )
      )
        return false;
      if (status.live) watchHost();
      else stopDirect();
      // The host worker is the only cloud writer while it is available.
      // Direct encrypted sync remains available when the host is offline.
      report(workspace, "pending");
      try {
        const snapshot = await window.WorkspaceRuntime.fetchSnapshot(
          workspace,
          AbortSignal.timeout(2500),
        );
        const worker = status.workspaces?.[workspace];
        const payload = JSON.stringify(items(workspace));
        if (
          worker?.revision === snapshot.revision &&
          !worker.pending &&
          !worker.error &&
          payload === JSON.stringify(snapshot.tasks)
        )
          report(workspace, "synced", payload);
      } catch {
        /* An unavailable snapshot must not start a second cloud writer. */
      }
      return true;
    } catch {
      return false;
    }
  }
  async function synchronize(workspace) {
    if (await backendOwnsSync(workspace)) return;
    if (!connection) await refreshConnection();
    if (!connection || !crypto.subtle) return;
    const target = connection;
    if (direct?.revoked) {
      report(workspace, "revoked");
      return;
    }
    await watchDirect(target);
    if (connection !== target) return schedule(workspace, 0);
    const { key, baseline, dirty } = definitions[workspace];
    const meta = stored(metaKey(workspace), {
      revision: null,
      baseline: stored(baseline, []),
    });
    const [
      { documentId, packCloudState, unpackCloudState },
      { mergeWorkspaceItems },
    ] = await Promise.all([
      import("./browser-cloud-crypto.mjs"),
      import("./workspace-data.mjs"),
    ]);
    const id = await documentId(target.namespace, workspace);
    const { response, data: remote } = await requestCloud(
      target,
      `/v1/documents/${id}`,
      undefined,
      target.events && meta.revision,
    );
    if (!response.ok && response.status !== 404 && response.status !== 304)
      throw new Error("Private cloud is unavailable");
    const cloud =
      response.status === 304
        ? { revision: meta.revision, tasks: meta.baseline }
        : response.ok
          ? await unpackCloudState(remote.payload, target.key)
          : null;
    if (connection !== target) return schedule(workspace, 0);
    const remoteRevision =
      response.status === 304 ? meta.revision : remote?.rev;
    if (
      cloud &&
      (!Array.isArray(cloud.tasks) ||
        !cloud.revision ||
        cloud.revision !== remoteRevision)
    )
      throw new Error("Private cloud snapshot validation failed");
    const raw = localStorage.getItem(key);
    const before = JSON.parse(raw ?? "[]");
    if (!Array.isArray(before)) throw new Error("Invalid local workspace");
    if (raw === null && !cloud) return;
    const merged = cloud
      ? raw === null
        ? cloud.tasks
        : mergeWorkspaceItems(meta.baseline, before, cloud.tasks)
      : before;
    const payload = JSON.stringify(merged),
      changed = payload !== JSON.stringify(before);
    if (changed) {
      save(key, merged);
      localStorage.setItem(dirty, "true");
      emit(workspace, merged);
    }
    if (cloud && payload === JSON.stringify(cloud.tasks)) {
      save(metaKey(workspace), {
        revision: remoteRevision,
        baseline: cloud.tasks,
        at: Date.now(),
      });
      report(workspace, "synced", payload);
      return;
    }
    report(workspace, "pending");
    const snapshot = {
      revision: crypto.randomUUID(),
      tasks: structuredClone(merged),
    };
    const encrypted = await packCloudState(snapshot, target.key);
    if (connection !== target) return schedule(workspace, 0);
    const result = await requestCloud(target, `/v1/documents/${id}`, {
      method: "PUT",
      body: JSON.stringify({
        rev: snapshot.revision,
        parent: remoteRevision ?? null,
        payload: encrypted,
      }),
    });
    if (result.response.status === 409) {
      schedule(workspace, 500);
      return;
    }
    if (connection !== target) return schedule(workspace, 0);
    if (!result.response.ok || result.data?.rev !== snapshot.revision)
      throw new Error("Private cloud save will retry");
    save(metaKey(workspace), {
      revision: snapshot.revision,
      baseline: snapshot.tasks,
      at: Date.now(),
    });
    if (JSON.stringify(items(workspace)) === payload)
      report(workspace, "synced", payload);
    else {
      report(workspace, "pending");
      schedule(workspace, 500);
    }
  }
  async function sync(workspace) {
    if (active.has(workspace)) {
      rerun.add(workspace);
      return active.get(workspace);
    }
    const hint = revisionHints.get(workspace);
    revisionHints.delete(workspace);
    if (
      hint &&
      connection &&
      stored(metaKey(workspace), null)?.revision === hint &&
      statuses.get(workspace)?.state === "synced" &&
      statuses.get(workspace)?.payload === JSON.stringify(items(workspace))
    )
      return;
    const operation = (async () => {
      try {
        if (navigator.locks && connection)
          await navigator.locks.request(
            `1a2o-cloud:${connection.namespace}:${workspace}`,
            () => synchronize(workspace),
          );
        else await synchronize(workspace);
        failures.delete(workspace);
      } catch (error) {
        report(workspace, error.revoked ? "revoked" : "pending");
        if (!error.revoked) {
          const wait = Math.min(300_000, (failures.get(workspace) || 7500) * 2);
          failures.set(workspace, wait);
          schedule(workspace, wait);
        }
      } finally {
        active.delete(workspace);
        if (rerun.delete(workspace)) schedule(workspace, 0);
      }
    })();
    active.set(workspace, operation);
    return operation;
  }
  function schedule(workspace, wait = 500) {
    clearTimeout(timers.get(workspace));
    timers.set(
      workspace,
      setTimeout(() => {
        timers.delete(workspace);
        sync(workspace);
      }, wait),
    );
  }
  function changed(workspace) {
    if (!definitions[workspace]) return;
    report(workspace, "pending");
    schedule(workspace);
  }
  async function hydrateAll() {
    await refreshConnection();
    await Promise.all(Object.keys(definitions).map(sync));
  }
  window.Onea2oCloud = {
    changed,
    sync,
    hydrateAll,
    displayStatus,
    hostLive: () =>
      !!hostFeed && !!hostStatus && Date.now() - hostSeen < 55_000,
    status: (workspace) => statuses.get(workspace),
  };
  if (channel)
    channel.onmessage = (event) => {
      if (definitions[event.data?.workspace])
        window.dispatchEvent(
          new CustomEvent("onea2o-cloud-merge", {
            detail: {
              workspace: event.data.workspace,
              items: items(event.data.workspace),
            },
          }),
        );
    };
  window.addEventListener("storage", (event) => {
    if (event.key === connectionKey) {
      const next = stored(connectionKey, null);
      if (!next || (next.deviceId && next.deviceId === connection?.deviceId)) {
        setConnection(next);
        scheduleAll();
      }
    }
    for (const [workspace, value] of Object.entries(definitions))
      if (event.key === value.key) schedule(workspace);
  });
  window.addEventListener("online", () => {
    direct?.socket?.reconnect();
    hydrateAll();
  });
  window.addEventListener("pagehide", () => {
    stopHost();
    stopDirect();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) hydrateAll();
  });
  window.addEventListener("focus", async () => {
    if (!connection?.events || !direct || (await getStatus())?.running)
      scheduleAll();
  });
  // Older private installations need pull sync until the new Worker is connected.
  setInterval(() => {
    if (!connection?.events || (hostFeed && !window.Onea2oCloud.hostLive()))
      scheduleAll();
  }, 15_000);
  import("./sync-events.mjs")
    .then(({ safetyInterval }) => {
      setInterval(() => {
        if (connection?.events && direct) scheduleAll();
      }, safetyInterval);
    })
    .catch(() => {});
  hydrateAll();
})();
