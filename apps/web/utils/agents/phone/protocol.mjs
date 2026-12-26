import {
  base64url,
  CompactEncrypt,
  compactDecrypt,
  exportJWK,
  generateKeyPair,
  importJWK,
} from "jose";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const encode = (value) => encoder.encode(JSON.stringify(value));
const decode = (bytes) => JSON.parse(decoder.decode(bytes));
const prefix = "onea2o://agents#";
export const randomKey = () =>
  base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
export const isKey = (key) =>
  typeof key === "string" && /^[A-Za-z0-9_-]{43}$/.test(key);
export const maxPacket = 768 * 1024;
export const protocol = "onea2o.agents.v1";

function check(condition) {
  if (!condition) throw new Error("Invalid Agents connection.");
}

export function relayUrl(value) {
  const url = new URL(value);
  check(url.protocol === "wss:" && url.origin === value);
  return url.origin;
}

function encrypt(value, key, alg = "dir") {
  return new CompactEncrypt(encode(value))
    .setProtectedHeader({ alg, enc: "A256GCM", typ: protocol })
    .encrypt(key);
}
async function decrypt(packet, key, alg = "dir") {
  check(typeof packet === "string" && packet.length <= maxPacket);
  const { protectedHeader, plaintext } = await compactDecrypt(packet, key, {
    keyManagementAlgorithms: [alg],
    contentEncryptionAlgorithms: ["A256GCM"],
  });
  check(protectedHeader.typ === protocol && !protectedHeader.zip);
  return decode(plaintext);
}

// The QR only carries an ephemeral public key, one-time proof and relay ticket.
// The permanent device credentials are generated on the phone.
export async function createInvite({ url, tenant, grant }) {
  const { privateKey, publicKey } = await generateKeyPair("ECDH-ES", {
    crv: "P-256",
  });
  const info = {
    url: relayUrl(url),
    tenant,
    grant,
    expires: Date.now() + 300_000,
    proof: randomKey(),
    token: randomKey(),
    publicKey: await exportJWK(publicKey),
  };
  return { ...info, privateKey, link: prefix + base64url.encode(encode(info)) };
}
export function openInvite(link) {
  check(
    typeof link === "string" && link.startsWith(prefix) && link.length < 1800,
  );
  const info = decode(base64url.decode(link.slice(prefix.length)));
  relayUrl(info.url);
  check(
    isKey(info.tenant) &&
      isKey(info.proof) &&
      isKey(info.token) &&
      Number.isSafeInteger(info.expires),
  );
  check(typeof info.grant === "string" && /^[a-f0-9]{64}$/.test(info.grant));
  check(
    info.publicKey?.kty === "EC" &&
      info.publicKey.crv === "P-256" &&
      !info.publicKey.d,
  );
  return info;
}
export async function enrollPhone(info, name) {
  const key = await importJWK(info.publicKey, "ECDH-ES");
  const device = {
    url: info.url,
    tenant: info.tenant,
    grant: info.grant,
    token: randomKey(),
    key: randomKey(),
  };
  const packet = await encrypt(
    { proof: info.proof, token: device.token, key: device.key, name },
    key,
    "ECDH-ES",
  );
  return { device, packet };
}
export async function readEnrollment(invite, packet) {
  check(invite.expires > Date.now() && packet.length < 4096);
  const { proof, key, token, name } = await decrypt(
    packet,
    invite.privateKey,
    "ECDH-ES",
  );
  check(
    proof === invite.proof &&
      isKey(key) &&
      isKey(token) &&
      key !== token &&
      token !== invite.token,
  );
  check(
    typeof name === "string" &&
      name.trim().length > 0 &&
      name.length <= 64 &&
      !/[\p{Cc}\p{Cf}]/u.test(name),
  );
  return { key, token, name: name.trim() };
}

// Each endpoint sends a new challenge on every socket. Application data
// must bind both challenges, even on the first request after reconnecting.
// Callers serialize their socket reads and writes in arrival order.
export function createSession(role, key, now = Date.now) {
  check((role === "phone" || role === "pc") && isKey(key));
  const secret = base64url.decode(key),
    local = randomKey();
  let remote,
    offset = 0,
    out = 0,
    received = 0;
  return {
    hello: () => encrypt({ role, local, at: now() }, secret),
    async send(body) {
      check(remote && body && typeof body === "object");
      const packet = await encrypt(
        { role, local, remote, seq: ++out, at: now() + offset, body },
        secret,
      );
      check(packet.length <= maxPacket);
      return packet;
    },
    async receive(packet) {
      const frame = await decrypt(packet, secret);
      check(
        frame.role === (role === "pc" ? "phone" : "pc") &&
          isKey(frame.local) &&
          Number.isSafeInteger(frame.at),
      );
      if (!remote) {
        check(!("body" in frame) && !("remote" in frame));
        remote = frame.local;
        // Express send time on the receiver's clock, independent of clock skew.
        offset = frame.at - now();
        return null;
      }
      check(
        frame.local === remote &&
          frame.remote === local &&
          frame.seq === received + 1,
      );
      check(
        Math.abs(now() - frame.at) < 60_000 &&
          frame.body &&
          typeof frame.body === "object",
      );
      received++;
      return frame.body;
    },
  };
}
