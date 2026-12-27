import { resolve } from "node:path";
import { createHmac, createHash, randomBytes } from "node:crypto";
import {
  localKey,
  seal,
  unseal,
} from "../../apps/web/utils/todo/cloud-sync-core.mjs";
import { atomicWrite, readText } from "../../apps/web/utils/storage/files.mjs";
import {
  isKey,
  relayUrl,
} from "../../apps/web/utils/agents/phone/protocol.mjs";

export const directory = resolve(
  import.meta.dirname,
  "../../.context/phone-agents",
);

export function vault(env = process.env, root = directory) {
  const key = createHmac("sha256", localKey(env))
    .update("1a2o/phone-agents/v1")
    .digest();
  const file = (name) => resolve(root, `${name}.enc`);
  const prefix = (name) => `agents1-${name}:`;
  return {
    async read(name, fallback) {
      try {
        return JSON.parse(
          unseal(await readText(file(name)), key, prefix(name)),
        );
      } catch (error) {
        if (error.code === "ENOENT" && fallback !== undefined) return fallback;
        throw error;
      }
    },
    save(name, data) {
      return atomicWrite(
        file(name),
        seal(JSON.stringify(data), key, prefix(name)),
      );
    },
  };
}
export function validate(config) {
  relayUrl(config.url);
  if (
    !isKey(config.tenant) ||
    ![config.signature, config.grant].every(
      (x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x),
    )
  )
    throw new Error("Invalid relay configuration.");
  return config;
}
export function issueInstallation(url, secret) {
  if (!isKey(secret)) throw new Error("Missing relay signing key.");
  const tenant = randomBytes(32).toString("base64url");
  const sign = (scope) =>
    createHmac("sha256", secret).update(`${scope}:${tenant}`).digest("hex");
  return validate({ url, tenant, signature: sign("pc"), grant: sign("phone") });
}

// The optional private build receives only this independent display capability.
// No pairing, phone, operator or workstation credential goes into an APK.
export function displayTarget({ url, tenant, signature }, secret, token) {
  if (
    !isKey(token) ||
    !isKey(tenant) ||
    !isKey(secret) ||
    createHmac("sha256", secret).update(`pc:${tenant}`).digest("hex") !==
      signature
  )
    throw new Error("The relay operator does not match this PC.");
  const channel = createHash("sha256").update(token).digest("hex");
  return {
    endpoint:
      relayUrl(url).replace(/^wss:/, "https:") + `/v1/${tenant}/display`,
    channel,
    display: createHmac("sha256", secret)
      .update(`display:${tenant}:${channel}`)
      .digest("hex"),
  };
}
