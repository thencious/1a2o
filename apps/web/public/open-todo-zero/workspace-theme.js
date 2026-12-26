// Run before the stylesheet. The editor lives in its own document and stays
// mounted while switching tabs. Changing the palette must preserve its undo stack.
(() => {
  const root = document.documentElement;
  const system = matchMedia("(prefers-color-scheme: dark)");
  let host;
  try {
    if (window.parent !== window) host = window.parent.document.documentElement;
  } catch {
    // A cross-origin embedding cannot expose its theme.
  }
  function isDark() {
    if (host?.classList.contains("dark")) return true;
    if (host?.classList.contains("light")) return false;
    try {
      const saved = localStorage.getItem("theme");
      if (saved === "light" || saved === "dark") return saved === "dark";
    } catch {
      // OS colors also work with storage disabled.
    }
    return system.matches;
  }
  function apply() {
    const dark = isDark();
    root.classList.toggle("dark", dark);
    root.classList.toggle("light", !dark);
  }
  apply();
  const observer = new MutationObserver(apply);
  function connect() {
    if (host)
      observer.observe(host, { attributes: true, attributeFilter: ["class"] });
    apply();
  }
  connect();
  window.addEventListener("pageshow", connect);
  window.addEventListener("pagehide", () => observer.disconnect());
  window.addEventListener("storage", apply);
  system.addEventListener("change", apply);
})();
