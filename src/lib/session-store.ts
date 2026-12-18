import { createHash } from "node:crypto";
import { Pool } from "pg";

export type StoredSession = { userId: string; csrfToken: string; expiresAt: number };
export type SqlResult = { rows: Record<string, unknown>[] };
export interface SessionSqlClient { query(sql: string, values?: unknown[]): Promise<SqlResult> }
export interface SessionStore {
  save(tokenHash: string, session: StoredSession): Promise<void>;
  get(tokenHash: string): Promise<StoredSession | null>;
  revoke(tokenHash: string): Promise<void>;
  purgeExpired(): Promise<void>;
}

export const hashSessionToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

const memoryGlobal = globalThis as typeof globalThis & { __requestFlowMemorySessions?: Map<string, StoredSession> };
const memorySessions = memoryGlobal.__requestFlowMemorySessions ?? (memoryGlobal.__requestFlowMemorySessions = new Map());

/** Process-local adapter is for local development and tests only. Production always selects PostgreSQL. */
export class MemorySessionStore implements SessionStore {
  async save(tokenHash: string, session: StoredSession) { memorySessions.set(tokenHash, { ...session }); }
  async get(tokenHash: string) { const value = memorySessions.get(tokenHash); return value ? { ...value } : null; }
  async revoke(tokenHash: string) { memorySessions.delete(tokenHash); }
  async purgeExpired() { const now = Date.now(); for (const [token, session] of memorySessions) if (session.expiresAt <= now) memorySessions.delete(token); }
}

/** Database adapter stores only a SHA-256 hash of the bearer cookie, never the cookie itself. */
export class PostgresSessionStore implements SessionStore {
  constructor(private readonly client: SessionSqlClient) {}
  async save(tokenHash: string, session: StoredSession) {
    await this.client.query(
      `INSERT INTO requestflow_sessions (token_hash, user_id, csrf_token, expires_at) VALUES ($1, $2, $3, $4)`,
      [tokenHash, session.userId, session.csrfToken, new Date(session.expiresAt).toISOString()],
    );
  }
  async get(tokenHash: string): Promise<StoredSession | null> {
    const result = await this.client.query(
      `SELECT user_id, csrf_token, expires_at FROM requestflow_sessions WHERE token_hash = $1 AND expires_at > NOW() LIMIT 1`,
      [tokenHash],
    );
    const row = result.rows[0];
    if (!row) return null;
    const expiresAt = new Date(String(row.expires_at)).getTime();
    if (!Number.isFinite(expiresAt)) return null;
    return { userId: String(row.user_id), csrfToken: String(row.csrf_token), expiresAt };
  }
  async revoke(tokenHash: string) {
    await this.client.query(`DELETE FROM requestflow_sessions WHERE token_hash = $1`, [tokenHash]);
  }
  async purgeExpired() {
    await this.client.query(`DELETE FROM requestflow_sessions WHERE expires_at <= NOW()`);
  }
}

const poolGlobal = globalThis as typeof globalThis & { __requestFlowPgPool?: Pool; __requestFlowPgUrl?: string };
function postgresClient(): SessionSqlClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required for production session storage.");
  if (!poolGlobal.__requestFlowPgPool || poolGlobal.__requestFlowPgUrl !== connectionString) {
    poolGlobal.__requestFlowPgPool?.end().catch(() => undefined);
    poolGlobal.__requestFlowPgPool = new Pool({
      connectionString,
      max: 1,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 5_000,
      query_timeout: 8_000,
    });
    poolGlobal.__requestFlowPgUrl = connectionString;
  }
  const pool = poolGlobal.__requestFlowPgPool;
  return { query: async (sql, values) => {
    const result = await pool.query(sql, values as unknown[] | undefined);
    return { rows: result.rows as Record<string, unknown>[] };
  } };
}

const memoryStore = new MemorySessionStore();
export function getSessionStore(): SessionStore {
  if (process.env.NODE_ENV === "production") return new PostgresSessionStore(postgresClient());
  return memoryStore;
}
