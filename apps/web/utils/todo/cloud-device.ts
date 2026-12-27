import "server-only";
import { createHash, createHmac } from "node:crypto";
import { getCloudSyncConnection } from "./cloud-sync";
import { SafeError } from "@/utils/error";

// Several local editor frames can launch together. A device is registered
// once per server session and installation, never once per frame refresh.
const registered = new Map<
  string,
  { fingerprint: string; ready: Promise<void>; until: number }
>();

export async function getCloudDeviceConnection(
  userId: string,
  sessionId: string,
) {
  const config = await getCloudSyncConnection(userId);
  if (!config) return null;
  const id = deviceId(sessionId);
  const token = createHmac("sha256", config.token)
    .update(`onea2o-device:${sessionId}`)
    .digest("hex");
  const docs = ["tasks", "notes"].map((workspace) =>
    createHash("sha256")
      .update(`${config.namespace}:${workspace}`)
      .digest("hex"),
  );
  const fingerprint = createHash("sha256")
    .update([config.url, token, ...docs].join("\n"))
    .digest("hex");
  const existing = registered.get(id);
  if (
    !existing ||
    existing.fingerprint !== fingerprint ||
    existing.until <= Date.now()
  ) {
    const ready = registerDevice(config, id, token, docs);
    registered.set(id, {
      fingerprint,
      ready,
      until: Date.now() + 12 * 60 * 60 * 1000,
    });
    if (registered.size > 256)
      registered.delete(registered.keys().next().value ?? "");
    try {
      await ready;
    } catch (error) {
      if (registered.get(id)?.ready === ready) registered.delete(id);
      throw error;
    }
  } else await existing.ready;
  return {
    url: config.url,
    namespace: config.namespace,
    key: config.key,
    token,
    deviceId: id,
    events: config.events,
  };
}

async function registerDevice(
  config: { url: string; token: string },
  id: string,
  token: string,
  docs: string[],
) {
  const response = await fetch(`${config.url}/v1/devices/${id}`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ token, docs }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok)
    throw new SafeError(
      "Could not refresh this device's private cloud connection. Reconnect the device and try again.",
      503,
    );
}
export async function revokeCloudDevice(userId: string, sessionId: string) {
  registered.delete(deviceId(sessionId));
  const config = await getCloudSyncConnection(userId);
  if (!config) return;
  const response = await fetch(
    `${config.url}/v1/devices/${deviceId(sessionId)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${config.token}` },
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok)
    throw new SafeError(
      "Could not revoke this device's cloud connection. Try Disconnect again.",
      503,
    );
}
function deviceId(sessionId: string) {
  return createHash("sha256")
    .update(`onea2o-device:${sessionId}`)
    .digest("hex");
}
