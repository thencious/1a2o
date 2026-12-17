import { rename, rm, stat } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { HostRuntime } from "@inboxzero/mail-core/ports/runtime";
import {
  createQueuedSqliteDriver,
  type SqlRow,
  type SqliteDriver,
  type SqliteConnection,
} from "./driver";
import type { MessageBodyCodec } from "./message-body-codec";

export function nodeMailCrypto(): Pick<HostRuntime, "randomId" | "sha256"> {
  return {
    randomId: () => randomUUID(),
    async sha256(bytes) {
      return new Uint8Array(createHash("sha256").update(bytes).digest());
    },
  };
}

// The engine process owns this connection and node:sqlite is synchronous, so
// inline zlib avoids a threadpool hop per message without blocking any UI.
export const nodeBodyCodec: MessageBodyCodec = {
  deflate: async (bytes) => deflateRawSync(bytes),
  inflate: async (bytes) => inflateRawSync(bytes),
};

export function createNodeSqliteDriver(path = ":memory:"): SqliteDriver {
  const writer = new DatabaseSync(path);
  // An in-memory database is private to its connection, so it reads through
  // the writer.
  let reader = writer;
  try {
    writer.exec("PRAGMA foreign_keys=ON");
    if (path !== ":memory:") {
      writer.exec("PRAGMA journal_mode=WAL");
      writer.exec("PRAGMA synchronous=NORMAL");
      // WAL lets a second connection read the last committed state while a
      // write transaction is open, so reads never queue behind writes.
      reader = new DatabaseSync(path, { readOnly: true });
    }
  } catch (error) {
    writer.close();
    throw error;
  }
  const writeConnection = nodeConnection(writer);
  return createQueuedSqliteDriver(
    writeConnection,
    reader === writer ? writeConnection : nodeConnection(reader),
  );
}

function nodeConnection(database: DatabaseSync): SqliteConnection {
  return {
    exec: (sql) => database.exec(sql),
    close: () => database.close(),
    prepare(sql) {
      const stmt = database.prepare(sql);
      return {
        query: (bindings) => stmt.all(...bindings) as SqlRow[],
        execute: (bindings) => Number(stmt.run(...bindings).changes),
        close() {
          // Older desktop Node releases free statements through the driver.
          if ("close" in stmt && typeof stmt.close === "function") stmt.close();
        },
      };
    },
  };
}

export async function openOrQuarantineNodeMailbox(path: string): Promise<{
  driver: SqliteDriver;
  quarantinedPaths: string[];
}> {
  if (path === ":memory:") {
    return { driver: createNodeSqliteDriver(path), quarantinedPaths: [] };
  }
  let driver: SqliteDriver | null = null;
  try {
    driver = createNodeSqliteDriver(path);
    await assertReadableMailbox(driver);
    return { driver, quarantinedPaths: [] };
  } catch (error) {
    if (driver) {
      await driver.close().catch(() => undefined);
    }
    if (!isCorruptSqliteError(error)) throw error;
    const quarantinedPaths = await quarantineMailboxFiles(path);
    return {
      driver: createNodeSqliteDriver(path),
      quarantinedPaths,
    };
  }
}

export async function wipeNodeMailbox(path: string): Promise<void> {
  if (path === ":memory:") return;
  await Promise.all(
    mailboxSidecars(path).map((file) => rm(file, { force: true })),
  );
}

async function assertReadableMailbox(driver: SqliteDriver): Promise<void> {
  await driver.read((tx) => tx.query("SELECT name FROM sqlite_master LIMIT 1"));
}

async function quarantineMailboxFiles(path: string): Promise<string[]> {
  const stamp = Date.now();
  const moved: string[] = [];
  for (const source of mailboxSidecars(path)) {
    if (!(await pathExists(source))) continue;
    const destination = `${source}.corrupt-${stamp}`;
    await rename(source, destination);
    moved.push(destination);
  }
  return moved;
}

function mailboxSidecars(path: string): string[] {
  return [path, `${path}-wal`, `${path}-shm`];
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

function isCorruptSqliteError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const errcode = "errcode" in error ? Number(error.errcode) : Number.NaN;
  const message = "message" in error ? String(error.message).toLowerCase() : "";
  return (
    errcode === 11 ||
    errcode === 26 ||
    message.includes("not a database") ||
    message.includes("database disk image is malformed") ||
    message.includes("file is encrypted or is not a database")
  );
}
