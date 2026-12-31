import type { InArgs, InStatement } from "@libsql/client";
import { getClient } from "./index";

// Keep raw SQLite queries parameterized and all multi-statement writes atomic.
export function query(sql: string, ...args: InArgs & (string | number)[]) {
  const statement = { sql, args };
  return {
    statement,
    async first<T = Record<string, unknown>>(
      column?: string,
    ): Promise<T | null> {
      const row = (await getClient().execute(statement)).rows[0];
      if (!row) return null;
      return (column ? row[column] : row) as T;
    },
    async all<T = Record<string, unknown>>() {
      const result = await getClient().execute(statement);
      return { results: result.rows as unknown as T[] };
    },
    async run() {
      const result = await getClient().execute(statement);
      return { changes: result.rowsAffected };
    },
  };
}

export async function batch(commands: { statement: InStatement }[]) {
  return getClient().batch(
    commands.map((command) => command.statement),
    "write",
  );
}
