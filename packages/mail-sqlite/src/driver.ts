export type SqlValue = null | string | number | Uint8Array;
export type SqlRow = Record<string, SqlValue>;

export interface SqlTransaction {
  exec(sql: string): Promise<void>;
  execute(
    sql: string,
    bindings?: readonly SqlValue[],
  ): Promise<{ changedRows: number }>;
  query(sql: string, bindings?: readonly SqlValue[]): Promise<SqlRow[]>;
}

export interface SqliteDriver {
  close(): Promise<void>;
  read<T>(work: (tx: SqlTransaction) => Promise<T>): Promise<T>;
  write<T>(work: (tx: SqlTransaction) => Promise<T>): Promise<T>;
}

type Statement = {
  execute(bindings: readonly SqlValue[]): number;
  query(bindings: readonly SqlValue[]): SqlRow[];
  close(): void;
};

export type SqliteConnection = {
  prepare(sql: string): Statement;
  exec(sql: string): void;
  close(): void | Promise<void>;
};

// Node's WAL reader can run independently. In memory and in the browser
// there's a single connection, so reads join the same transaction queue.
export function createQueuedSqliteDriver(
  writer: SqliteConnection,
  reader: SqliteConnection = writer,
): SqliteDriver {
  const writes = transactionQueue(writer);
  const reads = reader === writer ? writes : transactionQueue(reader);
  let closing: Promise<void> | undefined;

  async function close() {
    // The writer checkpoints the WAL after all readers have drained.
    try {
      if (reads !== writes) await reads.close();
    } finally {
      await writes.close();
    }
  }
  const closed = () => Promise.reject(new Error("sqlite driver is closed"));
  return {
    read: (work) => (closing ? closed() : reads.run("BEGIN", work)),
    write: (work) => (closing ? closed() : writes.run("BEGIN IMMEDIATE", work)),
    close: () => (closing ??= close()),
  };
}

// Each connection owns its prepared statements. Bound the number of distinct
// query shapes retained for searches and variable-length IN clauses.
const MAX_STATEMENTS = 64;
function transactionQueue(connection: SqliteConnection) {
  let tail = Promise.resolve();
  const statements = new Map<string, Statement>();
  function execute<T>(sql: string, apply: (statement: Statement) => T) {
    let stmt = statements.get(sql);
    if (!stmt) {
      if (statements.size >= MAX_STATEMENTS) {
        const oldest = statements.entries().next().value;
        if (oldest) {
          statements.delete(oldest[0]);
          oldest[1].close();
        }
      }
      stmt = connection.prepare(sql);
      statements.set(sql, stmt);
    }
    try {
      return apply(stmt);
    } catch (error) {
      // Do not reuse a cursor or bindings after a failed step.
      statements.delete(sql);
      stmt.close();
      throw error;
    }
  }
  const tx: SqlTransaction = {
    async exec(sql) {
      connection.exec(sql);
    },
    async query(sql, bindings = []) {
      return execute(sql, (s) => s.query(bindings));
    },
    async execute(sql, bindings = []) {
      return { changedRows: execute(sql, (s) => s.execute(bindings)) };
    },
  };
  return {
    run<T>(begin: string, work: (tx: SqlTransaction) => Promise<T>) {
      const run = tail.then(async () => {
        connection.exec(begin);
        try {
          const result = await work(tx);
          connection.exec("COMMIT");
          return result;
        } catch (error) {
          try {
            connection.exec("ROLLBACK");
          } catch {
            // SQLite can roll back the transaction itself.
          }
          throw error;
        }
      });
      tail = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
    async close() {
      await tail;
      for (const stmt of statements.values()) stmt.close();
      statements.clear();
      await connection.close();
    },
  };
}
