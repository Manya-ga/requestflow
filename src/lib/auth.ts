import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { User } from "./types";
import { userStore } from "./user-store";

export const SESSION_COOKIE_NAME = "requestflow_session";
export const SESSION_TTL_SECONDS = 30 * 60;

/** Server registry-backed identity lookup; the browser never chooses a role. */
export const demoUsers = new Proxy({} as Record<string, User>, { get: (_target, id: string | symbol) => typeof id === "string" ? userStore.get(id) : undefined, ownKeys: () => userStore.list().map((user) => user.id), getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });

export const DEMO_PASSWORD = "RequestFlowDemo2026!";
const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();

export function verifyDemoCredentials(email: string, password: string): User | null {
  const normalizedEmail = email.trim().toLowerCase();
  const user = userStore.list().find((candidate) => candidate.email?.toLowerCase() === normalizedEmail)
    ?? (normalizedEmail === "reviewer@requestflow.demo" ? userStore.get("reviewer-1") : undefined);
  const passwordMatches = timingSafeEqual(digest(password), digest(DEMO_PASSWORD));
  return user && user.active !== false && passwordMatches ? user : null;
}

export function getSessionById(id: string | undefined): AuthenticatedSession | null {
  if (!id) return null;
  const stored = sessions.get(id);
  if (!stored) return null;
  if (stored.expiresAt <= Date.now()) {
    sessions.delete(id);
    return null;
  }
  const user = userStore.get(stored.userId);
  if (!user || user.active === false) {
    sessions.delete(id);
    return null;
  }
  return { id, user, csrfToken: stored.csrfToken, expiresAt: stored.expiresAt };
}

type StoredSession = { userId: string; csrfToken: string; expiresAt: number };
export type AuthenticatedSession = { id: string; user: User; csrfToken: string; expiresAt: number };
const sessionGlobal = globalThis as typeof globalThis & {
  __requestFlowSessions?: Map<string, StoredSession>;
};
const sessions = sessionGlobal.__requestFlowSessions ?? (sessionGlobal.__requestFlowSessions = new Map<string, StoredSession>());

/** Creates a random opaque bearer token and keeps its identity mapping only on the server. */
export function createDemoSession(userId: string): AuthenticatedSession | null {
  const user = userStore.get(userId);
  if (!user || user.active === false) return null;
  if (!user) return null;

  const now = Date.now();
  for (const [id, session] of sessions) {
    if (session.expiresAt <= now) sessions.delete(id);
  }

  const id = randomBytes(32).toString("base64url");
  const csrfToken = randomBytes(32).toString("base64url");
  const expiresAt = now + SESSION_TTL_SECONDS * 1000;
  sessions.set(id, { userId: user.id, csrfToken, expiresAt });
  return { id, user, csrfToken, expiresAt };
}

/** Resolves the cookie against the server registry and rejects expired or revoked sessions. */
export function getAuthenticatedSession(request: Request): AuthenticatedSession | null {
  return getSessionById(readCookie(request.headers.get("cookie"), SESSION_COOKIE_NAME) ?? undefined);
}

export function invalidateSession(sessionId: string): void {
  sessions.delete(sessionId);
}

/** SameSite cookies are defense-in-depth; require same-origin and a session-bound token as well. */
export function verifyCsrf(request: Request, session: AuthenticatedSession): boolean {
  const origin = request.headers.get("origin");
  if (!origin || !isSameOrigin(request, origin)) return false;
  const supplied = request.headers.get("x-csrf-token");
  if (!supplied) return false;
  const expectedBytes = Buffer.from(session.csrfToken);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

export function isSameOrigin(request: Request, origin = request.headers.get("origin")): boolean {
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export function sessionCookie(sessionId: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${sessionId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure}`;
}

export function expiredSessionCookie(): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secure}`;
}

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  const prefix = `${name}=`;
  const item = header.split(";").map((value) => value.trim()).find((value) => value.startsWith(prefix));
  return item ? item.slice(prefix.length) || null : null;
}
