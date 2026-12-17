import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

export function applyWindowsProxy(env) {
  if (process.platform !== "win32") return;
  if (env.HTTPS_PROXY || env.https_proxy) {
    enableProxyForFetch(env);
    return;
  }

  try {
    const settings = execFileSync(
      "reg.exe",
      [
        "query",
        "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings",
        "/f",
        "Proxy*",
        "/v",
      ],
      {
        encoding: "utf8",
        windowsHide: true,
        timeout: 3000,
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    const endpoint = localProxyEndpoint(settings);
    if (!endpoint) return;
    env.HTTPS_PROXY = endpoint;
    enableProxyForFetch(env);
  } catch {
    // The launcher also works on machines without a configured proxy.
  }
}

export function localProxyEndpoint(settings) {
  if (!/^[ \t]*ProxyEnable[ \t]+REG_DWORD[ \t]+0x0*1[ \t]*$/im.test(settings))
    return null;
  const proxy = settings
    .match(/^[ \t]*ProxyServer[ \t]+REG_SZ[ \t]+(.+)$/im)?.[1]
    ?.trim();
  if (!proxy) return null;
  const endpoint =
    proxy.match(/(?:^|;)\s*https=([^;]+)/i)?.[1]?.trim() ?? proxy;
  const local = endpoint.match(
    /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|\[::1\]):(\d+)$/i,
  );
  if (!local || Number(local[1]) < 1 || Number(local[1]) > 65535) return null;
  return endpoint.includes("://") ? endpoint : `http://${endpoint}`;
}

function enableProxyForFetch(env) {
  // Node's built-in fetch needs explicit opt-in, unlike the Google SDK.
  env.NODE_USE_ENV_PROXY ??= "1";
  const bypass = new Set(
    (env.no_proxy || env.NO_PROXY || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  );
  for (const host of ["localhost", "127.0.0.1", "::1", "[::1]"])
    bypass.add(host);
  env.NO_PROXY = [...bypass].join(",");
  if (env.no_proxy !== undefined) env.no_proxy = env.NO_PROXY;
}

export function webLaunchEnvironment() {
  const webEnvironment = { ...process.env };
  applyWindowsProxy(webEnvironment);
  const proxyKey = createHash("sha256")
    .update(
      JSON.stringify([
        webEnvironment.HTTPS_PROXY || webEnvironment.https_proxy || "",
        webEnvironment.no_proxy || webEnvironment.NO_PROXY || "",
        webEnvironment.NODE_USE_ENV_PROXY || "",
      ]),
    )
    .digest("hex");
  return { webEnvironment, proxyKey };
}
