import { describe, expect, it } from "vitest";
import { createDemoSession, getAuthenticatedSession, invalidateSession, SESSION_COOKIE_NAME, sessionCookie, verifyCsrf, verifyDemoCredentials } from "../src/lib/auth";
import { demoLogin, getCurrentSession, listRequests, login, logout, signup } from "../src/lib/http";

function request(cookie?: string, options: { origin?: string; csrf?: string; body?: string } = {}) {
  const headers = new Headers();
  if (cookie) headers.set("cookie", cookie);
  if (options.origin !== undefined) headers.set("origin", options.origin);
  if (options.csrf !== undefined) headers.set("x-csrf-token", options.csrf);
  if (options.body !== undefined) headers.set("content-type", "application/json");
  return new Request("http://localhost/api/auth/session", {
    method: options.body === undefined ? "GET" : "POST", headers,
    ...(options.body === undefined ? {} : { body: options.body }),
  });
}

describe("credential login and server-validated sessions", () => {
  it("supports server-only demo role login and registered Creator signup", async () => {
    const creator = await demoLogin(request(undefined, { origin: "http://localhost", body: JSON.stringify({ role: "CREATOR" }) }));
    expect(creator.status).toBe(200);
    expect((await creator.json()).data.user.role).toBe("CREATOR");
    const manager = await demoLogin(request(undefined, { origin: "http://localhost", body: JSON.stringify({ role: "REVIEWER" }) }));
    expect((await manager.json()).data.user.role).toBe("REVIEWER");
    const admin = await demoLogin(request(undefined, { origin: "http://localhost", body: JSON.stringify({ role: "ADMIN" }) }));
    expect((await admin.json()).data.user.role).toBe("ADMIN");

    const email = `new.creator.${Date.now()}@requestflow.demo`;
    const created = await signup(request(undefined, { origin: "http://localhost", body: JSON.stringify({ name: "New Creator", email, password: "secure-password-2026" }) }));
    expect(created.status).toBe(201);
    expect((await created.json()).data.user.role).toBe("CREATOR");
  });
  it("authenticates Creator and Reviewer from server-side credential records", async () => {
    expect(verifyDemoCredentials("creator@requestflow.demo", "RequestFlowDemo2026!")?.role).toBe("CREATOR");
    expect(verifyDemoCredentials("reviewer@requestflow.demo", "RequestFlowDemo2026!")?.role).toBe("REVIEWER");
    expect(verifyDemoCredentials("admin@requestflow.demo", "RequestFlowDemo2026!")?.role).toBe("ADMIN");
    const response = await login(request(undefined, { origin: "http://localhost", body: JSON.stringify({ email: "creator@requestflow.demo", password: "RequestFlowDemo2026!" }) }));
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(response.headers.get("set-cookie")).toContain("SameSite=Lax");
    expect((await response.json()).data.user.role).toBe("CREATOR");
  });
  it("rejects incorrect credentials and frontend-supplied roles", async () => {
    const invalid = await login(request(undefined, { origin: "http://localhost", body: JSON.stringify({ email: "creator@requestflow.demo", password: "wrong" }) }));
    const forged = await login(request(undefined, { origin: "http://localhost", body: JSON.stringify({ email: "creator@requestflow.demo", password: "RequestFlowDemo2026!", role: "REVIEWER" }) }));
    expect(invalid.status).toBe(401);
    expect(forged.status).toBe(400);
    expect(verifyDemoCredentials("reviewer@requestflow.demo", "wrong")).toBeNull();
  });
  it("rejects missing and invalid sessions and does not accept x-user-id", async () => {
    expect(await getAuthenticatedSession(request())).toBeNull();
    expect(await getAuthenticatedSession(request(SESSION_COOKIE_NAME + "=invalid"))).toBeNull();
    expect((await getCurrentSession(request())).status).toBe(401);
    expect((await listRequests(request(undefined))).status).toBe(401);
    expect(await getAuthenticatedSession(new Request("http://localhost/api/auth/session", { headers: { "x-user-id": "creator-1" } }))).toBeNull();
  });
  it("ignores forged x-user-id when the session is valid", async () => {
    const session = (await createDemoSession("creator-1"))!;
    const forged = new Request("http://localhost/api/auth/session", { headers: { cookie: SESSION_COOKIE_NAME + "=" + session.id, "x-user-id": "reviewer-1" } });
    expect((await getAuthenticatedSession(forged))?.user.role).toBe("CREATOR");
  });
  it("requires a matching origin and session-bound CSRF token", async () => {
    const session = (await createDemoSession("creator-1"))!;
    expect(verifyCsrf(request(SESSION_COOKIE_NAME + "=" + session.id, { origin: "http://localhost", csrf: session.csrfToken }), session)).toBe(true);
    expect(verifyCsrf(request(SESSION_COOKIE_NAME + "=" + session.id, { origin: "http://localhost", csrf: "wrong" }), session)).toBe(false);
    expect(verifyCsrf(request(SESSION_COOKIE_NAME + "=" + session.id, { origin: "https://attacker.example", csrf: session.csrfToken }), session)).toBe(false);
    expect(verifyCsrf(request(sessionCookie(session.id), { csrf: session.csrfToken }), session)).toBe(false);
  });
  it("logout clears the cookie and invalidates the session", async () => {
    const session = (await createDemoSession("reviewer-1"))!;
    const cookie = SESSION_COOKIE_NAME + "=" + session.id;
    const response = await logout(request(cookie, { origin: "http://localhost", csrf: session.csrfToken }));
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(await getAuthenticatedSession(request(cookie))).toBeNull();
    invalidateSession(session.id);
  });
});
