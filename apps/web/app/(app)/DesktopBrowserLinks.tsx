"use client";

import { useEffect } from "react";
import { toastError } from "@/components/Toast";

export function DesktopBrowserLinks() {
  useEffect(() => {
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) ||
      !navigator.userAgent.includes("Windows") ||
      navigator.userAgent.includes("Electron")
    )
      return;
    let disposed = false;
    let cleanup: (() => void) | undefined;
    const endpoint = "/api/user/link-browser";
    fetch(endpoint)
      .then((response) => (response.ok ? response.json() : null))
      .then((settings) => {
        if (disposed || !settings?.selected) return;
        function external(value?: string | URL) {
          if (!value) return;
          try {
            const url = new URL(value, location.href);
            if (
              url.origin !== location.origin &&
              ["http:", "https:"].includes(url.protocol)
            )
              return url.href;
          } catch {}
        }
        function launch(url: string) {
          fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url }),
          })
            .then((response) => {
              if (!response.ok) throw new Error();
            })
            .catch(() =>
              toastError({ description: "Could not open your desktop browser" }),
            );
        }
        const original = window.open;
        window.open = function (value, target, features) {
          const url = external(value);
          if (url && (!target || target === "_blank")) {
            launch(url);
            return null;
          }
          return original.call(window, value, target, features);
        };
        function click(event: MouseEvent) {
          const anchor =
            event.target instanceof Element
              ? event.target.closest("a[href]")
              : null;
          if (
            !(anchor instanceof HTMLAnchorElement) ||
            anchor.hasAttribute("download") ||
            event.defaultPrevented ||
            event.button > 1
          )
            return;
          const url = external(anchor.href);
          if (url) {
            event.preventDefault();
            launch(url);
          }
        }
        document.addEventListener("click", click);
        document.addEventListener("auxclick", click);
        cleanup = () => {
          window.open = original;
          document.removeEventListener("click", click);
          document.removeEventListener("auxclick", click);
        };
      })
      .catch(() => {});
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, []);
  return null;
}
