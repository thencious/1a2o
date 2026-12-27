import { lazy, Suspense, useEffect, useState } from "react";
import { Mic } from "lucide-react";
import useSWR from "swr";
import { agentDrafts } from "./backend.mjs";

// Bind the desktop shell's integration points to the packaged Android shell.
// The editor, picker, menus, rendering, scheduler and their CSS stay shared.
export default function dynamic(load) {
  const Component = lazy(() =>
    load().then((component) => ({ default: component })),
  );
  return function Screen(props) {
    return (
      <Suspense
        fallback={<p className="m-auto text-muted-foreground">Opening…</p>}
      >
        <Component {...props} />
      </Suspense>
    );
  };
}

export function useDefaultAgentEditor() {
  return ["chat"];
}
export function useTheme() {
  return { resolvedTheme: "dark" };
}
export function toastError({ description }) {
  window.dispatchEvent(
    new CustomEvent("agents:error", { detail: description }),
  );
}
export function WorkspaceAlert({ description }) {
  return (
    <p role="alert" className="phone-alert">
      {description}
    </p>
  );
}
export function VoiceInput({ onInsert }) {
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!active) return;
    const result = (e) => {
      setActive(false);
      if (e.detail) onInsert(e.detail);
    };
    window.addEventListener("agents:speech", result);
    return () => window.removeEventListener("agents:speech", result);
  }, [active, onInsert]);
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 px-2 text-xs"
      aria-label="Dictate"
      disabled={active}
      onClick={() => {
        setActive(true);
        window.dispatchEvent(new Event("agents:dictate"));
      }}
    >
      <Mic className="size-4" /> Dictate
    </button>
  );
}

// No local PTY or access to the general workspace session in an Agents pairing.
export function useDraftSource(thread) {
  const { data, mutate } = useSWR(
    thread ? ["agent-drafts", thread] : null,
    () => agentDrafts(thread),
    { refreshInterval: 20000, errorRetryCount: 1 },
  );
  return {
    data,
    mutate,
    consume: (draft, dismiss) =>
      agentDrafts(thread, { draftId: draft.id, dismiss }),
  };
}
export function AgentTerminal() {
  return null;
}
export async function loadTerminal() {
  throw new Error("CLI editor is available on the PC.");
}
