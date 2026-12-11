import { execFileSync } from "node:child_process";

export function applyWindowsProxy(env) {
  if (process.platform !== "win32") return;
  if (env.HTTPS_PROXY || env.https_proxy) {
    enableProxyForFetch(env);
    return;
  }

  try {
    const script = "$p=Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'; if($p.ProxyEnable -eq 1){$p.ProxyServer}";
    const settings = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      encoding: "utf8", windowsHide: true, timeout: 5000,
    }).trim();
    const endpoint = settings.match(/(?:^|;)https=([^;]+)/i)?.[1] ?? settings;
    if (!/^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|\[::1\]):\d+$/i.test(endpoint)) return;
    env.HTTPS_PROXY = endpoint.includes("://") ? endpoint : `http://${endpoint}`;
    enableProxyForFetch(env);
  } catch {
    // The launcher also works on machines without a configured proxy.
  }
}

function enableProxyForFetch(env) {
  // Node's built-in fetch needs explicit opt-in, unlike the Google SDK.
  env.NODE_USE_ENV_PROXY ??= "1";
  const bypass = new Set((env.no_proxy || env.NO_PROXY || "").split(",").map(value => value.trim()).filter(Boolean));
  for (const host of ["localhost", "127.0.0.1", "::1", "[::1]"]) bypass.add(host);
  env.NO_PROXY = [...bypass].join(",");
  if (env.no_proxy !== undefined) env.no_proxy = env.NO_PROXY;
}
