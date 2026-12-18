import { z } from "zod";
import {
  createDemoSession, expiredSessionCookie, getAuthenticatedSession, isDemoPasswordConfigured, verifyDemoCredentials,
  invalidateSession, isSameOrigin, sessionCookie, verifyCsrf,
} from "./auth";
import { requestService } from "./request-service";
import { collaborationService } from "./collaboration-service";
import { fulfillmentService } from "./fulfillment-service";
import { adminService } from "./admin-service";
import { userStore, departmentStore } from "./user-store";
import { notificationStore } from "./store";
import { RequestServiceError } from "./request-service-error";
import type { AuthenticatedSession } from "./auth";
import type { Status } from "./types";
import type { SessionStore } from "./session-store";
import { getCredentialStore, verifyPassword } from "./credential-store";
import { assignmentSchema, createRequestSchema, createUserSchema, departmentSchema, emptyActionSchema, loginSchema, signupSchema, demoLoginSchema, messageSchema, rejectSchema, updateDraftSchema, updateUserSchema, routeToHandlerSchema, fulfillmentActionSchema, receiptConfirmationSchema } from "./schemas";
import { BusinessDatabaseUnavailableError, listAuditLogs, withBusinessTransaction } from "./business-database";

const noStore = { "Cache-Control": "no-store" };
export const ok = (data: unknown, status = 200, headers: HeadersInit = {}) =>
  Response.json({ success: true, data }, { status, headers: { ...noStore, ...headers } });
export const fail = (message: string, status: number, details?: unknown, headers: HeadersInit = {}) =>
  Response.json({ success: false, error: { message, ...(details === undefined ? {} : { details }) } }, {
    status,
    headers: { ...noStore, ...headers },
  });

export async function jsonBody<S extends z.ZodType>(request: Request, schema: S) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { response: fail("Request body must be valid JSON.", 400) } as const;
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return { response: fail("Request body did not pass validation.", 400, parsed.error.flatten()) } as const;
  }
  return { data: parsed.data } as const;
}

export async function requireSession(request: Request, store?: SessionStore): Promise<{ session: AuthenticatedSession } | { response: Response }> {
  try {
    const session = await getAuthenticatedSession(request, store);
    if (session) return { session };
    return { response: fail("Authentication required. Sign in with a demo identity.", 401) };
  } catch {
    return { response: fail("Session storage is unavailable. Check the production database configuration.", 503) };
  }
}

export function requireCsrf(request: Request, session: AuthenticatedSession): Response | null {
  return verifyCsrf(request, session)
    ? null
    : fail("CSRF validation failed. Reload the page and try again.", 403);
}

export async function respond(work: () => unknown | Promise<unknown>, status = 200): Promise<Response> {
  try {
    return ok(await withBusinessTransaction(work), status);
  } catch (error) {
    if (error instanceof RequestServiceError) return fail(error.message, error.status);
    if (error instanceof BusinessDatabaseUnavailableError) return fail(error.message, 503);
    return fail("An unexpected server error occurred.", 500);
  }
}

/** Login validates demo credentials and resolves role only from the server registry. */
export async function login(request: Request, store?: SessionStore): Promise<Response> {
  if (!isSameOrigin(request)) return fail("Sign-in must be requested from this application origin.", 403);
  const parsed = await jsonBody(request, loginSchema);
  if ("response" in parsed && parsed.response) return parsed.response;
  let user = isDemoPasswordConfigured()
    ? verifyDemoCredentials(parsed.data.email, parsed.data.password)
    : null;
  if (!user) {
    if (parsed.data.email.trim().toLowerCase().endsWith("@requestflow.demo")) {
      return fail("The email or password is incorrect.", 401);
    }
    try {
      const credential = await getCredentialStore().findByEmail(parsed.data.email);
      if (credential?.active && verifyPassword(parsed.data.password, credential.passwordHash)) {
        user = userStore.addWithId(credential.id, {
          role: credential.role,
          name: credential.name,
          email: credential.email,
          departmentId: credential.departmentId,
          active: credential.active,
        });
      }
    } catch {
      return fail("Account storage is unavailable. Check the database configuration.", 503);
    }
  }
  if (!user) return fail("The email or password is incorrect.", 401);
  let session;
  try { session = await createDemoSession(user.id, store); }
  catch { return fail("Session storage is unavailable. Check the production database configuration.", 503); }
  if (!session) return fail("Demo identity is unavailable.", 500);
  return ok(
    { user: session.user, csrfToken: session.csrfToken },
    200,
    { "Set-Cookie": sessionCookie(session.id) },
  );
}

export async function demoLogin(request: Request, store?: SessionStore): Promise<Response> {
  if (!isSameOrigin(request)) return fail("Sign-in must be requested from this application origin.", 403);
  const parsed = await jsonBody(request, demoLoginSchema);
  if ("response" in parsed && parsed.response) return parsed.response;
  if (!isDemoPasswordConfigured()) return fail("Demo sign-in is not configured on this deployment.", 503);
  const emailByRole = {
    CREATOR: "creator@requestflow.demo",
    REVIEWER: "manager@requestflow.demo",
    ADMIN: "admin@requestflow.demo",
  } as const;
  const user = verifyDemoCredentials(emailByRole[parsed.data.role], process.env.REQUESTFLOW_DEMO_PASSWORD ?? "RequestFlowDemo2026!");
  if (!user) return fail("Demo authentication failed. Please try again.", 401);
  try {
    const session = await createDemoSession(user.id, store);
    if (!session) return fail("Demo identity is unavailable.", 500);
    return ok(
      { user: session.user, csrfToken: session.csrfToken },
      200,
      { "Set-Cookie": sessionCookie(session.id) },
    );
  } catch {
    return fail("Session storage is unavailable. Check the production database configuration.", 503);
  }
}

export async function signup(request: Request, store?: SessionStore): Promise<Response> {
  if (!isSameOrigin(request)) return fail("Sign-up must be requested from this application origin.", 403);
  const parsed = await jsonBody(request, signupSchema);
  if ("response" in parsed && parsed.response) return parsed.response;
  try {
    const credential = await getCredentialStore().create(parsed.data);
    const user = userStore.addWithId(credential.id, {
      role: "CREATOR",
      name: credential.name,
      email: credential.email,
      departmentId: "dept-operations",
      active: true,
    });
    const session = await createDemoSession(user.id, store);
    if (!session) return fail("Your account was created, but sign-in could not be completed.", 500);
    return ok(
      { user: session.user, csrfToken: session.csrfToken },
      201,
      { "Set-Cookie": sessionCookie(session.id) },
    );
  } catch (error) {
    if (error instanceof Error && error.message === "EMAIL_EXISTS") {
      return fail("An account with this email already exists.", 409);
    }
    return fail("Account storage is unavailable. Check the database configuration.", 503);
  }
}

export async function getCurrentSession(request: Request, store?: SessionStore): Promise<Response> {
  const auth = await requireSession(request, store);
  if ("response" in auth) {
    if (auth.response.status !== 401) return auth.response;
    return fail("No valid demo session. Please sign in.", 401, undefined, { "Set-Cookie": expiredSessionCookie() });
  }
  return ok({ user: auth.session.user, csrfToken: auth.session.csrfToken });
}

export async function logout(request: Request, store?: SessionStore): Promise<Response> {
  const auth = await requireSession(request, store);
  if ("response" in auth) {
    if (auth.response.status !== 401) return auth.response;
    return fail("No valid demo session. Please sign in.", 401, undefined, { "Set-Cookie": expiredSessionCookie() });
  }
  const csrfError = requireCsrf(request, auth.session);
  if (csrfError) return csrfError;
  try { await invalidateSession(auth.session.id, store); }
  catch { return fail("Session storage is unavailable. Logout could not be completed.", 503); }
  return ok({ loggedOut: true }, 200, { "Set-Cookie": expiredSessionCookie() });
}

export async function listRequests(request: Request): Promise<Response> {
  const auth = await requireSession(request);
  if ("response" in auth) return auth.response;
  return respond(() => requestService.listAccessible(auth.session.user));
}

export async function createRequest(request: Request): Promise<Response> {
  const auth = await requireSession(request);
  if ("response" in auth) return auth.response;
  const csrfError = requireCsrf(request, auth.session);
  if (csrfError) return csrfError;
  const parsed = await jsonBody(request, createRequestSchema);
  if ("response" in parsed && parsed.response) return parsed.response;
  return respond(() => requestService.create(auth.session.user, parsed.data), 201);
}

export async function updateRequest(request: Request, id: string): Promise<Response> {
  const auth = await requireSession(request);
  if ("response" in auth) return auth.response;
  const csrfError = requireCsrf(request, auth.session);
  if (csrfError) return csrfError;
  const parsed = await jsonBody(request, updateDraftSchema);
  if ("response" in parsed && parsed.response) return parsed.response;
  return respond(() => requestService.updateDraft(auth.session.user, id, parsed.data));
}

export async function getRequest(request: Request, id: string): Promise<Response> {
  const auth = await requireSession(request);
  if ("response" in auth) return auth.response;
  return respond(() => requestService.getAccessible(auth.session.user, id));
}

export async function transitionRequest(request: Request, id: string, target: Status): Promise<Response> {
  const auth = await requireSession(request);
  if ("response" in auth) return auth.response;
  const csrfError = requireCsrf(request, auth.session);
  if (csrfError) return csrfError;
  const parsed = await jsonBody(request, emptyActionSchema);
  if ("response" in parsed && parsed.response) return parsed.response;
  return respond(() => requestService.transition(auth.session.user, id, target));
}

export async function rejectRequest(request: Request, id: string): Promise<Response> {
  const auth = await requireSession(request);
  if ("response" in auth) return auth.response;
  const csrfError = requireCsrf(request, auth.session);
  if (csrfError) return csrfError;
  const parsed = await jsonBody(request, rejectSchema);
  if ("response" in parsed && parsed.response) return parsed.response;
  return respond(() => requestService.transition(auth.session.user, id, "MANAGER_REJECTED", parsed.data.reason));
}









export async function getDirectory(request: Request): Promise<Response> {
  const auth = await requireSession(request);
  if ("response" in auth) return auth.response;
  return respond(() => ({ departments: departmentStore.list(), managers: userStore.list().filter((user) => user.role === "REVIEWER" && user.active !== false).map((manager) => ({ ...manager, department: departmentStore.get(manager.departmentId ?? "")?.name ?? "Unassigned" })), handlers: userStore.list().filter((user) => user.role === "DEPARTMENT_HANDLER" && user.active !== false).map((handler) => ({ ...handler, department: departmentStore.get(handler.departmentId ?? "")?.name ?? "Unassigned" })), creators: userStore.list().filter((user) => user.role === "CREATOR" && user.active !== false).map(({ id, name }) => ({ id, name })) }));
}
export async function postMessage(request: Request, id: string): Promise<Response> {
  const auth = await requireSession(request); if ("response" in auth) return auth.response;
  const csrfError = requireCsrf(request, auth.session); if (csrfError) return csrfError;
  const parsed = await jsonBody(request, messageSchema); if ("response" in parsed && parsed.response) return parsed.response;
  return respond(() => collaborationService.addMessage(auth.session.user, id, parsed.data.content));
}
export async function listNotifications(request: Request): Promise<Response> {
  const auth = await requireSession(request); if ("response" in auth) return auth.response;
  return respond(() => notificationStore.listFor(auth.session.user.id).filter((item) => {
    try { requestService.getAccessible(auth.session.user, item.requestId); return true; }
    catch { return false; }
  }));
}
export async function markNotificationRead(request: Request, id: string): Promise<Response> {
  const auth = await requireSession(request); if ("response" in auth) return auth.response;
  const csrfError = requireCsrf(request, auth.session); if (csrfError) return csrfError;
  const parsed = await jsonBody(request, emptyActionSchema); if ("response" in parsed && parsed.response) return parsed.response;
  return respond(() => {
    const changed = notificationStore.markRead(auth.session.user.id, id);
    if (!changed) throw new RequestServiceError("Notification not found.", 404);
    return { read: true };
  });
}
export async function adminWorkflowAction(request: Request, id: string, target: Status): Promise<Response> {
  const auth = await requireSession(request); if ("response" in auth) return auth.response;
  if (auth.session.user.role !== "ADMIN") return fail("Only Admins can review requests.", 403);
  const csrfError = requireCsrf(request, auth.session); if (csrfError) return csrfError;
  const needsComment = target === "ADMIN_REJECTED" || target === "RETURNED_FOR_CLARIFICATION";
  let comment: string | undefined;
  if (needsComment) {
    const parsed = await jsonBody(request, rejectSchema);
    if ("response" in parsed && parsed.response) return parsed.response;
    comment = parsed.data.reason;
  } else {
    const parsed = await jsonBody(request, emptyActionSchema);
    if ("response" in parsed && parsed.response) return parsed.response;
  }
  return respond(() => requestService.transition(auth.session.user, id, target, comment));
}
export async function adminAudit(request: Request): Promise<Response> {
  const auth = await requireSession(request); if ("response" in auth) return auth.response;
  if (auth.session.user.role !== "ADMIN") return fail("Only Admins can view audit history.", 403);
  if (process.env.NODE_ENV !== "production") {
    return respond(() => adminService.listAllRequests(auth.session.user).flatMap((record) =>
      record.activityHistory.map((entry) => ({
        id: entry.id,
        requestId: record.id,
        userId: entry.actorId,
        userRole: userStore.get(entry.actorId)?.role ?? "UNKNOWN",
        action: entry.action,
        previousStatus: null,
        newStatus: record.status,
        occurredAt: entry.timestamp,
        comments: entry.details ?? null,
      })),
    ).sort((left, right) => right.occurredAt.localeCompare(left.occurredAt)).slice(0, 1000));
  }
  try {
    await withBusinessTransaction(() => undefined);
    return ok(await listAuditLogs());
  } catch (error) {
    return fail(error instanceof BusinessDatabaseUnavailableError ? error.message : "Audit history is unavailable.", 503);
  }
}
export async function adminUsers(request: Request): Promise<Response> {
  const auth = await requireSession(request); if ("response" in auth) return auth.response;
  if (request.method === "GET") return respond(() => adminService.listUsers(auth.session.user));
  const csrfError = requireCsrf(request, auth.session); if (csrfError) return csrfError;
  const parsed = await jsonBody(request, createUserSchema); if ("response" in parsed && parsed.response) return parsed.response;
  return respond(() => adminService.createUser(auth.session.user, parsed.data), 201);
}
export async function adminUser(request: Request, id: string): Promise<Response> {
  const auth = await requireSession(request); if ("response" in auth) return auth.response;
  const csrfError = requireCsrf(request, auth.session); if (csrfError) return csrfError;
  const parsed = await jsonBody(request, updateUserSchema); if ("response" in parsed && parsed.response) return parsed.response;
  return respond(() => adminService.updateUser(auth.session.user, id, parsed.data));
}
export async function adminDepartments(request: Request): Promise<Response> {
  const auth = await requireSession(request); if ("response" in auth) return auth.response;
  if (request.method === "GET") return respond(() => adminService.listDepartments(auth.session.user));
  const csrfError = requireCsrf(request, auth.session); if (csrfError) return csrfError;
  const parsed = await jsonBody(request, departmentSchema); if ("response" in parsed && parsed.response) return parsed.response;
  return respond(() => adminService.createDepartment(auth.session.user, parsed.data.name), 201);
}
export async function adminDepartment(request: Request, id: string): Promise<Response> {
  const auth = await requireSession(request); if ("response" in auth) return auth.response;
  const csrfError = requireCsrf(request, auth.session); if (csrfError) return csrfError;
  const parsed = await jsonBody(request, departmentSchema); if ("response" in parsed && parsed.response) return parsed.response;
  return respond(() => adminService.updateDepartment(auth.session.user, id, parsed.data.name));
}
export async function adminRequests(request: Request): Promise<Response> {
  const auth = await requireSession(request); if ("response" in auth) return auth.response;
  return respond(() => adminService.listAllRequests(auth.session.user));
}
export async function reassignRequest(request: Request, id: string): Promise<Response> {
  const auth = await requireSession(request); if ("response" in auth) return auth.response;
  const csrfError = requireCsrf(request, auth.session); if (csrfError) return csrfError;
  const parsed = await jsonBody(request, assignmentSchema); if ("response" in parsed && parsed.response) return parsed.response;
  return respond(() => requestService.reassign(auth.session.user, id, parsed.data.assignedManagerId, parsed.data.departmentId));
}

export async function getMessages(request: Request, id: string): Promise<Response> {
  const auth = await requireSession(request); if ("response" in auth) return auth.response;
  return respond(() => collaborationService.listMessages(auth.session.user, id));
}

export async function routeRequestToHandler(request: Request, id: string): Promise<Response> {
  const auth = await requireSession(request); if ("response" in auth) return auth.response;
  const csrfError = requireCsrf(request, auth.session); if (csrfError) return csrfError;
  const parsed = await jsonBody(request, routeToHandlerSchema); if ("response" in parsed && parsed.response) return parsed.response;
  return respond(() => fulfillmentService.routeToHandler(auth.session.user, id, parsed.data));
}
export async function updateFulfillment(request: Request, id: string): Promise<Response> {
  const auth = await requireSession(request); if ("response" in auth) return auth.response;
  const csrfError = requireCsrf(request, auth.session); if (csrfError) return csrfError;
  const parsed = await jsonBody(request, fulfillmentActionSchema); if ("response" in parsed && parsed.response) return parsed.response;
  return respond(() => fulfillmentService.update(auth.session.user, id, parsed.data));
}
export async function confirmReceipt(request: Request, id: string): Promise<Response> {
  const auth = await requireSession(request); if ("response" in auth) return auth.response;
  const csrfError = requireCsrf(request, auth.session); if (csrfError) return csrfError;
  const parsed = await jsonBody(request, receiptConfirmationSchema); if ("response" in parsed && parsed.response) return parsed.response;
  return respond(() => fulfillmentService.confirmReceipt(auth.session.user, id));
}
export async function assignHandler(request: Request, id: string): Promise<Response> {
  const auth = await requireSession(request); if ("response" in auth) return auth.response;
  if (auth.session.user.role !== "ADMIN") return fail("Only Admins can use the handler reassignment endpoint.", 403);
  const csrfError = requireCsrf(request, auth.session); if (csrfError) return csrfError;
  const parsed = await jsonBody(request, routeToHandlerSchema); if ("response" in parsed && parsed.response) return parsed.response;
  return respond(() => fulfillmentService.routeToHandler(auth.session.user, id, parsed.data));
}
