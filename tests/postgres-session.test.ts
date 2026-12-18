import { afterEach, describe, expect, it } from "vitest";
import { getCurrentSession, login, logout } from "../src/lib/http";
import { PostgresSessionStore, type SessionSqlClient } from "../src/lib/session-store";

class SharedFakePostgres implements SessionSqlClient {
  rows = new Map<string, { user_id: string; csrf_token: string; expires_at: string }>();
  async query(sql: string, values: unknown[] = []) {
    if (sql.startsWith("INSERT INTO requestflow_sessions")) {
      this.rows.set(String(values[0]), { user_id: String(values[1]), csrf_token: String(values[2]), expires_at: String(values[3]) });
    } else if (sql.startsWith("SELECT user_id")) {
      const row = this.rows.get(String(values[0]));
      if (row && new Date(row.expires_at).getTime() > Date.now()) return { rows: [row] };
      return { rows: [] };
    } else if (sql.startsWith("DELETE FROM requestflow_sessions WHERE token_hash")) {
      this.rows.delete(String(values[0]));
    } else if (sql.startsWith("DELETE FROM requestflow_sessions WHERE expires_at")) {
      for (const [key, row] of this.rows) if (new Date(row.expires_at).getTime() <= Date.now()) this.rows.delete(key);
    }
    return { rows: [] };
  }
}

const mutableEnv = process.env as Record<string, string | undefined>;
const oldNodeEnv = mutableEnv.NODE_ENV;
const oldPassword = mutableEnv.REQUESTFLOW_DEMO_PASSWORD;
const oldDatabaseUrl = mutableEnv.DATABASE_URL;
afterEach(() => {
  if (oldNodeEnv === undefined) delete mutableEnv.NODE_ENV; else mutableEnv.NODE_ENV = oldNodeEnv;
  if (oldPassword === undefined) delete process.env.REQUESTFLOW_DEMO_PASSWORD; else process.env.REQUESTFLOW_DEMO_PASSWORD = oldPassword;
  if (oldDatabaseUrl === undefined) delete mutableEnv.DATABASE_URL; else mutableEnv.DATABASE_URL = oldDatabaseUrl;
});

function loginRequest(email: string, password: string) {
  return new Request("https://requestflow.example/api/auth/login", {
    method: "POST", headers: { origin: "https://requestflow.example", "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
}

describe("PostgreSQL-backed session adapter", () => {
  it("keeps a login valid and allows logout through a separate store instance", async () => {
    mutableEnv.NODE_ENV = "production";
    process.env.REQUESTFLOW_DEMO_PASSWORD = "test-only-demo-password";
    const database = new SharedFakePostgres();
    const firstInstance = new PostgresSessionStore(database);
    const secondInstance = new PostgresSessionStore(database);
    const response = await login(loginRequest("creator@requestflow.demo", "test-only-demo-password"), firstInstance);
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(response.headers.get("set-cookie")).toContain("Secure");
    const cookie = response.headers.get("set-cookie")!.split(";")[0];
    const sessionResponse = await getCurrentSession(new Request("https://requestflow.example/api/auth/session", { headers: { cookie } }), secondInstance);
    expect(sessionResponse.status).toBe(200);
    const sessionData = (await sessionResponse.json()).data;
    expect(sessionData.user.role).toBe("CREATOR");
    const logoutResponse = await logout(new Request("https://requestflow.example/api/auth/logout", { method: "POST", headers: { cookie, origin: "https://requestflow.example", "x-csrf-token": sessionData.csrfToken } }), secondInstance);
    expect(logoutResponse.status).toBe(200);
    expect((await getCurrentSession(new Request("https://requestflow.example/api/auth/session", { headers: { cookie } }), firstInstance)).status).toBe(401);
  });

  it("reports missing production session configuration as unavailable, not signed out", async () => {
    mutableEnv.NODE_ENV = "production";
    delete mutableEnv.DATABASE_URL;
    const response = await getCurrentSession(new Request("https://requestflow.example/api/auth/session"));
    expect(response.status).toBe(503);
  });

  it("rejects bad credentials and supports server-resolved dashboard roles", async () => {
    mutableEnv.NODE_ENV = "production";
    process.env.REQUESTFLOW_DEMO_PASSWORD = "test-only-demo-password";
    const database = new SharedFakePostgres();
    const store = new PostgresSessionStore(database);
    expect((await login(loginRequest("creator@requestflow.demo", "wrong-password"), store)).status).toBe(401);
    for (const [email, role] of [["manager@requestflow.demo", "REVIEWER"], ["handler.operations@requestflow.demo", "DEPARTMENT_HANDLER"], ["admin@requestflow.demo", "ADMIN"]]) {
      const response = await login(loginRequest(email, "test-only-demo-password"), store);
      expect(response.status).toBe(200);
      expect((await response.json()).data.user.role).toBe(role);
    }
  });
});
