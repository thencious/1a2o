import {
  captureWorkspaceFocus,
  workspaceOwns,
  type WorkspaceDomState,
} from "./dom-state";

// Only the visible workspace records interaction. Same-origin editor frames
// have their own selection and scroll events, including after frame navigation.
export function observeWorkspaceDom(
  container: HTMLElement,
  state: WorkspaceDomState,
  restoring: () => boolean,
  interact: () => void,
) {
  state.root = container;
  const documents = new Map<Document, () => void>(),
    frames = new Map<HTMLIFrameElement, () => void>();
  const bindDocument = (doc: Document) => {
    if (documents.has(doc)) return;
    const focus = (event: Event) => {
      const element = event.target as HTMLElement;
      if (element?.tagName === "A" && element.closest("aside,nav")) return;
      if (
        !restoring() &&
        element?.nodeType === 1 &&
        workspaceOwns(container, element)
      )
        captureWorkspaceFocus(state, element);
    };
    const selection = () => {
      const element = doc.activeElement;
      if (!restoring() && element && workspaceOwns(container, element))
        captureWorkspaceFocus(state, element);
    };
    const pointer = () => {
      interact();
      selection();
    };
    const scroll = (event: Event) => {
      if (restoring()) return;
      const target = event.target;
      if (target === doc) {
        const view = doc.defaultView;
        if (view)
          state.scroll.set(view, {
            x: view.scrollX,
            y: view.scrollY,
          });
      } else if (
        (target as Node)?.nodeType === 1 &&
        workspaceOwns(container, target as Node)
      ) {
        const element = target as HTMLElement;
        // Live transcripts and terminals follow new output themselves.
        if (element.closest('[data-workspace-scroll="managed"]')) return;
        state.scroll.set(element, {
          x: element.scrollLeft,
          y: element.scrollTop,
        });
      }
    };
    doc.addEventListener("focusin", focus, true);
    doc.addEventListener("focusout", focus, true);
    doc.addEventListener("selectionchange", selection);
    doc.addEventListener("pointerdown", pointer, true);
    doc.addEventListener("keydown", interact, true);
    doc.addEventListener("scroll", scroll, true);
    documents.set(doc, () => {
      doc.removeEventListener("focusin", focus, true);
      doc.removeEventListener("focusout", focus, true);
      doc.removeEventListener("selectionchange", selection);
      doc.removeEventListener("pointerdown", pointer, true);
      doc.removeEventListener("keydown", interact, true);
      doc.removeEventListener("scroll", scroll, true);
    });
  };
  function unbindDocument(doc: Document | null) {
    if (!doc) return;
    documents.get(doc)?.();
    documents.delete(doc);
  }
  function bindFrame(frame: HTMLIFrameElement) {
    if (frames.has(frame)) return;
    let doc: Document | null = null;
    const load = () => {
      unbindDocument(doc);
      doc = null;
      try {
        doc = frame.contentDocument;
        if (doc) bindDocument(doc);
      } catch {
        /* Cross-origin frames own their interaction. */
      }
    };
    frame.addEventListener("load", load);
    frames.set(frame, () => {
      frame.removeEventListener("load", load);
      unbindDocument(doc);
      frames.delete(frame);
    });
    load();
  }
  function visitFrames(node: Node, visit: (frame: HTMLIFrameElement) => void) {
    if (!(node instanceof Element)) return;
    if (node instanceof HTMLIFrameElement) visit(node);
    else if (node.childElementCount)
      node.querySelectorAll("iframe").forEach(visit);
  }
  bindDocument(container.ownerDocument);
  visitFrames(container, bindFrame);
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.removedNodes)
        visitFrames(node, (frame) => {
          if (!container.contains(frame)) frames.get(frame)?.();
        });
      for (const node of record.addedNodes) {
        if (container.contains(node)) visitFrames(node, bindFrame);
      }
    }
  });
  observer.observe(container, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
    for (const unbind of frames.values()) unbind();
    for (const unbind of documents.values()) unbind();
    for (const target of state.scroll.keys()) {
      if ("isConnected" in target && !target.isConnected)
        state.scroll.delete(target);
    }
  };
}
