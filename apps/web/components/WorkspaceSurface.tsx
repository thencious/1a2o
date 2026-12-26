"use client";

import {
  Activity,
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { WorkspaceSessions } from "@/components/WorkspaceSessions";
import { ErrorBoundary } from "@/components/ErrorBoundary";

type Surface = {
  root: HTMLDivElement;
  owner: HTMLDivElement | null;
  content: ReactNode;
};
type Attach = (owner: HTMLDivElement, content: ReactNode) => () => void;

// Home and the full tabs are layouts of the same live workspaces. One owner
// keeps the terminals, draft state and each revisioned editor's writer unique.
export const AgentSurface = createSurface("AgentSurface");
export const TaskSurface = createSurface("TaskSurface");
export const NoteSurface = createSurface("NoteSurface");

function createSurface(name: string) {
  const Context = createContext<Attach | null>(null);
  Context.displayName = name;

  function Provider({ children }: { children: ReactNode }) {
    const [surface, setSurface] = useState<Surface>();
    const root = useRef<HTMLDivElement | null>(null);
    const parking = useRef<HTMLDivElement>(null);
    const attach = useCallback<Attach>((owner, content) => {
      root.current ??= document.createElement("div");
      const element = root.current;
      element.className = "contents";
      if (element.parentNode !== owner) {
        // appendChild would reload an already mounted iframe.
        if (element.isConnected && typeof owner.moveBefore === "function")
          owner.moveBefore(element, null);
        else owner.append(element);
      }
      setSurface({ root: element, owner, content });
      return () => {
        if (
          element.parentNode === owner &&
          parking.current &&
          typeof parking.current.moveBefore === "function" &&
          element.isConnected
        )
          parking.current.moveBefore(element, null);
        setSurface((current) =>
          current?.owner === owner ? { ...current, owner: null } : current,
        );
      };
    }, []);
    return (
      <Context.Provider value={attach}>
        {children}
        <div ref={parking} hidden />
        {surface &&
          createPortal(
            <WorkspaceSessions>
              <Activity mode={surface.owner ? "visible" : "hidden"}>
                <ErrorBoundary extra={{ component: name }}>
                  {surface.content}
                </ErrorBoundary>
              </Activity>
            </WorkspaceSessions>,
            surface.root,
          )}
      </Context.Provider>
    );
  }

  function Slot({ children }: { children: ReactNode }) {
    const attach = useContext(Context);
    const slot = useRef<HTMLDivElement>(null);
    const detach = useRef<(() => void) | null>(null);
    useLayoutEffect(() => {
      if (slot.current && attach)
        detach.current = attach(slot.current, children);
    }, [attach, children]);
    useLayoutEffect(() => () => detach.current?.(), []);
    return attach ? <div className="contents" ref={slot} /> : children;
  }

  return { Provider, Slot };
}
