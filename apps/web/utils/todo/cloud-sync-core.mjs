import { gzipSync, gunzipSync } from "node:zlib";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";

export function localKey(env = process.env) {
  if (!env.EMAIL_ENCRYPT_SECRET || !env.EMAIL_ENCRYPT_SALT)
    throw new Error("Local encryption is not configured");
  return scryptSync(env.EMAIL_ENCRYPT_SECRET, env.EMAIL_ENCRYPT_SALT, 32);
}
export function seal(value, key, prefix = "sync1:") {
  const iv = randomBytes(16),
    cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return (
    prefix +
    Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("hex")
  );
}
export function unseal(value, key, prefix = "sync1:") {
  if (!value.startsWith(prefix)) throw new Error("Invalid encrypted snapshot");
  const bytes = Buffer.from(value.slice(prefix.length), "hex");
  if (bytes.length < 32) throw new Error("Invalid encrypted snapshot");
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 16));
  decipher.setAuthTag(bytes.subarray(16, 32));
  return Buffer.concat([
    decipher.update(bytes.subarray(32)),
    decipher.final(),
  ]).toString("utf8");
}

export function packCloudState(state, key) {
  return seal(
    `gzip1:${gzipSync(JSON.stringify(state)).toString("base64")}`,
    key,
  );
}
export function unpackCloudState(payload, key) {
  const plain = unseal(payload, key);
  return JSON.parse(
    plain.startsWith("gzip1:")
      ? gunzipSync(Buffer.from(plain.slice(6), "base64")).toString("utf8")
      : plain,
  );
}
