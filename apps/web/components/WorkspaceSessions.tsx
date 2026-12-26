"use client";

import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

type Session = { key: string; close: () => void };
const Sessions = createContext<Map<HTMLElement, Session> | null>(null);

// React Activity pauses effects on hide. Own live connections just outside
// that boundary so even removing a workspace while hidden releases them.
export function WorkspaceSessions({ children }: { children: ReactNode }) {
  const [sessions] = useState(() => new Map<HTMLElement, Session>());
  useEffect(
    () => () => {
      for (const session of sessions.values()) session.close();
      sessions.clear();
    },
    [sessions],
  );
  return <Sessions.Provider value={sessions}>{children}</Sessions.Provider>;
}

export function useWorkspaceSession<T extends HTMLElement>(
  host: RefObject<T | null>,
  key: string | null,
  open: (element: T) => () => void,
) {
  const sessions = useContext(Sessions);
  const start = useEffectEvent(open);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    if (!sessions) return key === null ? undefined : start(element);
    const previous = sessions.get(element);
    if (previous?.key !== key) {
      previous?.close();
      if (key === null) sessions.delete(element);
      else sessions.set(element, { key, close: start(element) });
    }
    return () => {
      // Hiding retains the same DOM node. Removing a panel detaches it.
      if (element.isConnected) return;
      sessions.get(element)?.close();
      sessions.delete(element);
    };
  }, [host, key, sessions]);
}
