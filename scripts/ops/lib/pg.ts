// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

export interface PgQueryResult {
  rows: Array<Record<string, unknown>>;
  rowCount?: number | null;
}

export interface PgClient {
  connect(): Promise<void>;
  end(): Promise<void>;
  query(text: string, params?: unknown[]): Promise<PgQueryResult>;
}

export function createPgClient(
  connectionString: string,
  timeoutMs = 10_000,
): PgClient {
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: timeoutMs,
  });
  return client as unknown as PgClient;
}

export async function withPgClient<T>(
  connectionString: string,
  fn: (client: PgClient) => Promise<T>,
  timeoutMs = 10_000,
): Promise<T> {
  const client = createPgClient(connectionString, timeoutMs);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end().catch(() => undefined);
  }
}

export function pgErrorCode(error: unknown): string | null {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
  ) {
    return (error as { code: string }).code;
  }
  return null;
}

export function pgErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof (error as { message?: unknown }).message === "string"
  ) {
    return (error as { message: string }).message;
  }
  return String(error);
}

/** Valida un nombre de base de datos antes de interpolarlo en DDL. */
export function isSafeDatabaseIdentifier(name: string): boolean {
  return /^[A-Za-z0-9_][A-Za-z0-9_-]{0,62}$/.test(name);
}

export function quoteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}
