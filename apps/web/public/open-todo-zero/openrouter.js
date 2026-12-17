import { analyzeTask } from "./task-analysis.mjs";
import * as deadlines from "./deadlines.js";
window.StillDeadlines = deadlines;
/* Personal OpenRouter OAuth PKCE. Connection persists on this device until disconnected. */
(() => {
  const storageKey = "still.openrouter.session",
    pendingKey = "still.openrouter.oauth";
  let key = "";
  if (!window.InboxTodoHost)
    try {
      key =
        localStorage.getItem(storageKey) ||
        sessionStorage.getItem(storageKey) ||
        "";
      if (key) {
        localStorage.setItem(storageKey, key);
        sessionStorage.removeItem(storageKey);
      }
    } catch {}
  const managed = window.InboxTodoHost;
  if (managed) key = managed.aiEnabled() ? "managed" : "";
  let stateText = key
    ? managed
      ? "Connected through 1a2o - shared AI allowance"
      : "Connected - free models only"
    : "Not connected";
  const listeners = new Set();
  const emit = () => listeners.forEach((fn) => fn(stateText));
  const setStatus = (s) => {
    stateText = s;
    emit();
  };
  const b64 = (bytes) =>
    btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  async function request(url, options) {
    if (managed && url === "https://openrouter.ai/api/v1/chat/completions")
      return managed.analyze(JSON.parse(options.body), options.signal);
    const controller = new AbortController(),
      timer = setTimeout(
        () => controller.abort(),
        url.endsWith("/chat/completions") ? 90_000 : 25_000,
      );
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }
  async function connect() {
    if (managed) {
      managed.setAI(true);
      key = "managed";
      setStatus("Connected through 1a2o - shared AI allowance");
      return;
    }
    const verifier = b64(crypto.getRandomValues(new Uint8Array(48))),
      state = b64(crypto.getRandomValues(new Uint8Array(24)));
    const challenge = b64(
      new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(verifier),
        ),
      ),
    );
    sessionStorage.setItem(
      pendingKey,
      JSON.stringify({ verifier, state, started: Date.now() }),
    );
    const callback = new URL(location.href);
    callback.search = "";
    callback.hash = "";
    const url = new URL("https://openrouter.ai/auth");
    url.search = new URLSearchParams({
      callback_url: callback.href,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state,
      key_label: "Open Todo Zero",
    }).toString();
    location.assign(url.href);
  }
  async function finish() {
    if (managed) return false;
    const url = new URL(location.href),
      code = url.searchParams.get("code");
    if (!code) return false;
    let pending;
    try {
      pending = JSON.parse(sessionStorage.getItem(pendingKey) || "null");
    } catch {}
    url.searchParams.delete("code");
    const returned = url.searchParams.get("state");
    url.searchParams.delete("state");
    history.replaceState(null, "", url.pathname + url.search + url.hash);
    sessionStorage.removeItem(pendingKey);
    if (
      !pending ||
      pending.state !== returned ||
      Date.now() - pending.started > 600_000
    ) {
      setStatus("Connection expired. Connect again.");
      return false;
    }
    setStatus("Connecting…");
    try {
      const response = await request("https://openrouter.ai/api/v1/auth/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          code_verifier: pending.verifier,
          code_challenge_method: "S256",
        }),
      });
      if (!response.ok) throw new Error("OpenRouter authorization failed");
      const data = await response.json();
      if (typeof data.key !== "string" || !data.key)
        throw new Error("OpenRouter authorization did not return an API key");
      key = data.key;
      localStorage.setItem(storageKey, key);
      sessionStorage.removeItem(storageKey);
      setStatus("Connected · free models only");
      return true;
    } catch {
      setStatus("Could not connect. Try again.");
      return false;
    }
  }
  function disconnect() {
    if (managed) {
      managed.setAI(false);
      key = "";
      setStatus("AI disabled for this checklist");
      return;
    }
    key = "";
    localStorage.removeItem(storageKey);
    sessionStorage.removeItem(storageKey);
    setStatus("Not connected");
  }
  async function detect(text, anchor, options = {}) {
    if (!key) throw new Error("OpenRouter is not connected");
    try {
      const result = await analyzeTask(text, anchor, {
        summarize: options.summarize,
        estimateWork:
          !managed || managed.policy().estimateWork || !!options.estimateWork,
        dateAt: (...parts) => new Date(...parts),
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        complete: async (body) => {
          if (managed && options.taskId) body.ruleTaskId = options.taskId;
          const response = await request(
            "https://openrouter.ai/api/v1/chat/completions",
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${key}`,
                "Content-Type": "application/json",
                "X-Title": "Open Todo Zero",
              },
              body: JSON.stringify(body),
            },
          );
          if (response.status === 401) {
            key = "";
            localStorage.removeItem(storageKey);
            sessionStorage.removeItem(storageKey);
          }
          return response;
        },
      });
      setStatus("Connected · free models only");
      return result;
    } catch (error) {
      setStatus(error.message);
      throw error;
    }
  }
  window.StillOpenRouter = {
    connect,
    finish,
    disconnect,
    detect,
    isConnected: () => !!key,
    status: () => stateText,
    onStatus: (fn) => listeners.add(fn),
  };
})();
