import { MailEngineStartupError } from "./startup-error";
import initSqlite, { type Database } from "@sqlite.org/sqlite-wasm";
import {
  createQueuedSqliteDriver,
  type SqlRow,
  type SqlValue,
  type SqliteDriver,
} from "@inboxzero/mail-sqlite/driver";

import { MAIL_ENGINE_OPFS_DIRECTORY } from "./opfs";

export async function createWasmSqliteDriver(input?: {
  name?: string;
  persist?: boolean;
}): Promise<SqliteDriver> {
  const sqlite = await initSqlite().catch((error: unknown) => {
    throw new MailEngineStartupError("wasm-init", error);
  });
  const persist = input?.persist !== false && typeof navigator !== "undefined";
  let database: Database;
  let release: () => Promise<void>;
  if (
    persist &&
    "storage" in navigator &&
    "getDirectory" in navigator.storage
  ) {
    try {
      const pool = await sqlite.installOpfsSAHPoolVfs({
        name: input?.name ?? "mail-engine",
        directory: MAIL_ENGINE_OPFS_DIRECTORY,
        initialCapacity: 8,
      });
      await pool.unpauseVfs();
      database = new pool.OpfsSAHPoolDb("/mailbox.sqlite");
      release = async () => {
        database.close();
        await pool.pauseVfs();
      };
    } catch (error) {
      throw new MailEngineStartupError("opfs-open", error);
    }
  } else {
    database = new sqlite.oo1.DB(":memory:");
    release = async () => {
      database.close();
    };
  }
  database.exec("PRAGMA foreign_keys=ON");
  return createQueuedSqliteDriver({
    close: release,
    exec: (sql) => {
      database.exec(sql);
    },
    prepare(sql) {
      const stmt = database.prepare(sql);
      return {
        query(bindings) {
          const rows: SqlRow[] = [];
          if (bindings.length) stmt.bind(bindings);
          // Looking up column names crosses the Wasm boundary. Do it once
          // per result set after the first step, when SQLite knows its schema.
          let columns: string[] | undefined;
          while (stmt.step()) {
            columns ??= stmt.getColumnNames([]);
            const values = stmt.get([]) as SqlValue[];
            const row: SqlRow = Object.create(null);
            for (let i = 0; i < columns.length; i++)
              row[columns[i]] = values[i];
            rows.push(row);
          }
          stmt.reset(true);
          return rows;
        },
        execute(bindings) {
          if (bindings.length) stmt.bind(bindings);
          stmt.step();
          stmt.reset(true);
          return database.changes();
        },
        close() {
          stmt.finalize();
        },
      };
    },
  });
}
