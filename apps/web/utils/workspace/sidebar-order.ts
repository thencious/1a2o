export const SIDEBAR_ORDER_KEY = "zenro:sidebar-tab-order:v1";

// The server cannot read localStorage. Seed only the CSS order before the
// streaming app shell paints. React takes over with real DOM order on hydration.
export const sidebarOrderBootstrap = `(() => {
  const style = document.documentElement.style;
  if (navigator.userAgent.includes("1a2o-Android/") && !navigator.userAgent.includes("1a2o-PhoneAgents/1")) style.setProperty("--sidebar-agents-display","none");
  try {
    const ids = JSON.parse(localStorage.getItem("${SIDEBAR_ORDER_KEY}") || "[]");
    if (!Array.isArray(ids) || !ids.every(id => typeof id === "string")) return;
    if (!ids.includes("contacts") && ids.includes("messages")) ids.splice(ids.indexOf("messages")+1,0,"contacts");
    [...new Set(ids)].forEach((id, i) => {
      if (/^[a-z-]+$/.test(id)) style.setProperty("--sidebar-order-"+id,String(i));
    });
  } catch {}
})();`;
