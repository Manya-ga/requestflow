import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { User } from "./types";
import { userStore } from "./user-store";
import { getSessionStore, hashSessionToken, type SessionStore } from "./session-store";
import { getCredentialStore } from "./credential-store";

export const SESSION_COOKIE_NAME = "requestflow_session";
export const SESSION_TTL_SECONDS = 30 * 60;
const LOCAL_DEMO_PASSWORD = "RequestFlowDemo2026!";
const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();

/** Server registry-backed identity lookup; the browser never chooses a role. */
export const demoUsers = new Proxy({} as Record<string, User>, { get: (_target, id: string | symbol) => typeof id === "string" ? userStore.get(id) : undefined, ownKeys: () => userStore.list().map((user) => user.id), getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });

export function isDemoPasswordConfigured(): boolean {
  return Boolean(process.env.REQUESTFLOW_DEMO_PASSWORD) || process.env.NODE_ENV !== "production";
}

export function verifyDemoCredentials(email: string, password: string): User | null {
  const normalizedEmail = email.trim().toLowerCase();
  const user = userStore.list().find((candidate) => candidate.email?.toLowerCase() === normalizedEmail)
    ?? (normalizedEmail === "reviewer@requestflow.demo" ? userStore.get("reviewer-1") : undefined);
  const expectedPassword = process.env.REQUESTFLOW_DEMO_PASSWORD ?? (process.env.NODE_ENV === "production" ? "" : LOCAL_DEMO_PASSWORD);
  const passwordMatches = timingSafeEqual(digest(password), digest(expectedPassword));
  return user && user.active !== false && expectedPassword && passwordMatches ? user : null;
}

export type AuthenticatedSession = { id: string; user: User; csrfToken: string; expiresAt: number };

type StoredSession = { userId: string; csrfToken: string; expiresAt: number };

/** Creates a random opaque cookie token; only its hash is persisted. */
export async function createDemoSession(userId: string, store: SessionStore = getSessionStore()): Promise<AuthenticatedSession | null> {
  const user = userStore.get(userId);
  if (!user || user.active === false) return null;
  await store.purgeExpired();
  const id = randomBytes(32).toString("base64url");
  const csrfToken = randomBytes(32).toString("base64url");
  const expiresAt = Date.now() + SESSION_TTL_SECONDS * 1000;
  const record: StoredSession = { userId: user.id, csrfToken, expiresAt };
  await store.save(hashSessionToken(id), record);
  return { id, user, csrfToken, expiresAt };
}

/** Resolves every cookie against the selected persistent store and re-resolves the role server-side. */
export async function getSessionById(id: string | undefined, store: SessionStore = getSessionStore()): Promise<AuthenticatedSession | null> {
  if (!id) return null;
  const tokenHash = hashSessionToken(id);
  const stored = await store.get(tokenHash);
  if (!stored) return null;
  if (stored.expiresAt <= Date.now()) {
    await store.revoke(tokenHash);
    return null;
  }
  let user = userStore.get(stored.userId);
  if (process.env.NODE_ENV === "production") {
    if (process.env.DATABASE_URL) {
      const credential = await getCredentialStore().findById(stored.userId);
      user = credential?.active ? userStore.addWithId(credential.id, {
        role: credential.role,
        name: credential.name,
        email: credential.email,
        departmentId: credential.departmentId,
        active: credential.active,
      }) : undefined;
    }
  } else if (!user) {
    const credential = await getCredentialStore().findById(stored.userId);
    if (credential?.active) {
      user = userStore.addWithId(credential.id, {
        role: credential.role,
        name: credential.name,
        email: credential.email,
        departmentId: credential.departmentId,
        active: credential.active,
      });
    }
  }
  if (!user || user.active === false) {
    await store.revoke(tokenHash);
    return null;
  }
  return { id, user, csrfToken: stored.csrfToken, expiresAt: stored.expiresAt };
}

export async function getAuthenticatedSession(request: Request, store: SessionStore = getSessionStore()): Promise<AuthenticatedSession | null> {
  return getSessionById(readCookie(request.headers.get("cookie"), SESSION_COOKIE_NAME) ?? undefined, store);
}

export async function invalidateSession(sessionId: string, store: SessionStore = getSessionStore()): Promise<void> {
  await store.revoke(hashSessionToken(sessionId));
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
  try { return new URL(origin).origin === new URL(request.url).origin; }
  catch { return false; }
}

export function sessionCookie(sessionId: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const expires = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toUTCString();
  return `${SESSION_COOKIE_NAME}=${sessionId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}; Expires=${expires}${secure}`;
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
