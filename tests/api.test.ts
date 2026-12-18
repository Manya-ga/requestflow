import { beforeEach, describe, expect, it } from "vitest";
import { adminDepartments, adminUsers, createRequest, getMessages, getRequest, listNotifications, listRequests, postMessage, rejectRequest, reassignRequest, transitionRequest, updateRequest } from "../src/lib/http";
import { createDemoSession, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { requestStore } from "../src/lib/store";
import { departmentStore, userStore } from "../src/lib/user-store";

const payload = { title: "Equipment request", description: "Please provide equipment for the new team.", assignedManagerId: "reviewer-1", departmentId: "dept-operations" };
async function req(userId?: string, body?: unknown, extraHeaders: Record<string, string> = {}) {
  const session = userId ? await createDemoSession(userId) : null;
  const headers: Record<string, string> = {
    origin: "http://localhost",
    ...extraHeaders,
    ...(session ? {
      cookie: `${SESSION_COOKIE_NAME}=${session.id}`,
      "x-csrf-token": session.csrfToken,
    } : {}),
    ...(body === undefined ? {} : { "content-type": "application/json" }),
  };
  return new Request("http://localhost/api/requests", {
    method: body === undefined ? "GET" : "POST",
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

beforeEach(() => { requestStore.clear(); userStore.clear(); departmentStore.clear(); });

describe("request API authorization", () => {
  it("returns 401 for missing, invalid, or header-only identity", async () => {
    const missing = await listRequests(await req());
    const forgedHeader = await listRequests(await req(undefined, undefined, { "x-user-id": "creator-1" }));
    const invalid = await listRequests(await req(undefined, undefined, { cookie: `${SESSION_COOKIE_NAME}=invalid` }));
    expect(missing.status).toBe(401);
    expect(forgedHeader.status).toBe(401);
    expect(invalid.status).toBe(401);
    expect((await missing.json()).success).toBe(false);
    expect((await createRequest(await req(undefined, payload))).status).toBe(401);
    expect((await getRequest(await req(undefined), "REQ-missing")).status).toBe(401);
    expect((await transitionRequest(await req(undefined, {}), "REQ-missing", "SUBMITTED")).status).toBe(401);
    expect((await rejectRequest(await req(undefined, {}), "REQ-missing")).status).toBe(401);
  });

  it("creates with 201, lists by role, and protects request ownership", async () => {
    const createdResponse = await createRequest(await req("creator-1", payload, { "x-user-id": "reviewer-1" }));
    expect(createdResponse.status).toBe(201);
    const created = (await createdResponse.json()).data;
    expect(created.status).toBe("DRAFT");
    expect(created.createdBy).toBe("creator-1");
    expect(created.assignedManagerId).toBe("reviewer-1");
    expect(created.assignmentHistory).toHaveLength(1);
    expect(created.assignmentHistory[0]).toMatchObject({ fromManagerId: null, toManagerId: "reviewer-1", changedBy: "creator-1" });
    expect((await (await listRequests(await req("creator-1"))).json()).data).toHaveLength(1);
    expect((await (await listRequests(await req("reviewer-1"))).json()).data).toHaveLength(0);
    expect((await getRequest(await req("creator-1"), created.id)).status).toBe(200);
    expect((await getRequest(await req("reviewer-1"), created.id)).status).toBe(404);
    expect((await createRequest(await req("reviewer-1", payload))).status).toBe(403);
    expect((await updateRequest(await req("reviewer-1", payload), created.id)).status).toBe(403);
    const updated = await updateRequest(await req("creator-1", { title: "Revised title", description: "Revised description long enough.", assignedManagerId: "reviewer-1", departmentId: "dept-operations" }), created.id);
    expect(updated.status).toBe(200);
    expect((await updated.json()).data.title).toBe("Revised title");
  });

  it("requires valid CSRF and rejects role fields in application bodies", async () => {
    const session = (await createDemoSession("creator-1"))!;
    const cookie = `${SESSION_COOKIE_NAME}=${session.id}`;
    const noCsrf = new Request("http://localhost/api/requests", {
      method: "POST", headers: { origin: "http://localhost", cookie, "content-type": "application/json" }, body: JSON.stringify(payload),
    });
    const badOrigin = new Request("http://localhost/api/requests", {
      method: "POST", headers: { origin: "https://attacker.example", cookie, "x-csrf-token": session.csrfToken, "content-type": "application/json" }, body: JSON.stringify(payload),
    });
    expect((await createRequest(noCsrf)).status).toBe(403);
    expect((await createRequest(badOrigin)).status).toBe(403);
    expect((await createRequest(await req("creator-1", { ...payload, role: "REVIEWER" }))).status).toBe(400);
  });

  it("enforces transitions and all Creator and Reviewer actions", async () => {
    const rejectedRequest = (await (await createRequest(await req("creator-1", payload))).json()).data;
    expect((await transitionRequest(await req("creator-1", {}), rejectedRequest.id, "SUBMITTED")).status).toBe(200);
    expect((await transitionRequest(await req("creator-1", {}), rejectedRequest.id, "APPROVED")).status).toBe(403);
    expect((await rejectRequest(await req("creator-1", { reason: "Should not be allowed." }), rejectedRequest.id)).status).toBe(403);
    expect((await transitionRequest(await req("reviewer-1", {}), rejectedRequest.id, "CANCELLED")).status).toBe(403);
    expect((await rejectRequest(await req("reviewer-1", { reason: "x" }), rejectedRequest.id)).status).toBe(400);
    const rejectionResponse = await rejectRequest(await req("reviewer-1", { reason: "Add a cost estimate." }), rejectedRequest.id);
    expect(rejectionResponse.status).toBe(200);
    const rejectedData = (await rejectionResponse.json()).data;
    expect(rejectedData.rejectionReason).toBe("Add a cost estimate.");
    expect(rejectedData.statusHistory.at(-1)).toMatchObject({ status: "MANAGER_REJECTED", changedBy: "reviewer-1" });
    expect(typeof rejectedData.statusHistory.at(-1).changedAt).toBe("string");
    expect((await transitionRequest(await req("creator-1", {}), rejectedRequest.id, "CANCELLED")).status).toBe(200);
    expect((await transitionRequest(await req("creator-1", {}), rejectedRequest.id, "SUBMITTED")).status).toBe(400);
    const reviewHistory = (await (await listRequests(await req("reviewer-1"))).json()).data;
    expect(reviewHistory.some((item: { id: string }) => item.id === rejectedRequest.id)).toBe(true);

    const approvedRequest = (await (await createRequest(await req("creator-1", payload))).json()).data;
    expect((await transitionRequest(await req("reviewer-1", {}), approvedRequest.id, "APPROVED")).status).toBe(400);
    expect((await transitionRequest(await req("creator-1", {}), approvedRequest.id, "SUBMITTED")).status).toBe(200);
    expect((await transitionRequest(await req("reviewer-1", {}), approvedRequest.id, "APPROVED")).status).toBe(200);
    const approvedData = (await (await getRequest(await req("creator-1"), approvedRequest.id)).json()).data;
    expect(approvedData.statusHistory.at(-1)).toMatchObject({ status: "APPROVED", changedBy: "reviewer-1" });
    expect(typeof approvedData.statusHistory.at(-1).changedAt).toBe("string");
    expect((await transitionRequest(await req("reviewer-1", {}), approvedRequest.id, "APPROVED")).status).toBe(400);
    expect((await transitionRequest(await req("creator-1", {}), approvedRequest.id, "CANCELLED")).status).toBe(400);
  });
});



describe("manager assignment, conversations, notifications and admin access", () => {
  it("routes a submitted request to its registered manager and blocks other managers", async () => {
    const created = (await (await createRequest(await req("creator-1", payload))).json()).data;
    expect(created.assignedManagerId).toBe("reviewer-1");
    expect((await transitionRequest(await req("creator-1", {}), created.id, "SUBMITTED")).status).toBe(200);
    const assignedQueue = (await (await listRequests(await req("reviewer-1"))).json()).data;
    const otherQueue = (await (await listRequests(await req("reviewer-2"))).json()).data;
    expect(assignedQueue.some((row: { id: string }) => row.id === created.id)).toBe(true);
    expect(otherQueue.some((row: { id: string }) => row.id === created.id)).toBe(false);
    expect((await transitionRequest(await req("reviewer-2", {}), created.id, "APPROVED")).status).toBe(403);
    expect((await rejectRequest(await req("reviewer-2", { reason: "Wrong manager" }), created.id)).status).toBe(403);
  });
  it("allows Admin reassignment and updates manager access", async () => {
    const created = (await (await createRequest(await req("creator-1", payload))).json()).data;
    await transitionRequest(await req("creator-1", {}), created.id, "SUBMITTED");
    expect((await reassignRequest(await req("reviewer-1", { assignedManagerId: "reviewer-2", departmentId: "dept-finance" }), created.id)).status).toBe(403);
    const reassigned = await reassignRequest(await req("admin-1", { assignedManagerId: "reviewer-2", departmentId: "dept-finance" }), created.id);
    expect(reassigned.status).toBe(200);
    const reassignedData = (await reassigned.json()).data;
    expect(reassignedData.assignmentHistory.at(-1)).toMatchObject({ fromManagerId: "reviewer-1", toManagerId: "reviewer-2", fromDepartmentId: "dept-operations", toDepartmentId: "dept-finance", changedBy: "admin-1" });
    expect(reassignedData.assignmentHistory.at(-1).changedAt).toBeTruthy();
    expect((await (await listRequests(await req("reviewer-1"))).json()).data.some((row: { id: string }) => row.id === created.id)).toBe(false);
    expect((await (await listRequests(await req("reviewer-2"))).json()).data.some((row: { id: string }) => row.id === created.id)).toBe(true);
    expect((await adminUsers(await req("creator-1"))).status).toBe(403);
    const adminView = (await (await listRequests(await req("admin-1"))).json()).data;
    expect(adminView.some((row: { id: string; activityHistory: { action: string }[] }) => row.id === created.id && row.activityHistory.some((item) => item.action === "REQUEST_REASSIGNED"))).toBe(true);
  });
  it("allows Creator and assigned manager messages and tracks notifications and activity", async () => {
    const created = (await (await createRequest(await req("creator-1", payload))).json()).data;
    await transitionRequest(await req("creator-1", {}), created.id, "SUBMITTED");
    expect((await postMessage(await req("reviewer-1", { content: "Could you clarify the delivery date?" }), created.id)).status).toBe(200);
    expect((await postMessage(await req("creator-1", { content: "Delivery is needed before month end." }), created.id)).status).toBe(200);
    expect((await postMessage(await req("reviewer-2", { content: "Unauthorized message." }), created.id)).status).toBe(403);
    expect((await getMessages(await req("reviewer-1"), created.id)).status).toBe(200);
    const conversation = (await (await getMessages(await req("creator-1"), created.id)).json()).data;
    expect(conversation).toHaveLength(2);
    expect(conversation[0]).toMatchObject({ requestId: created.id, content: "Could you clarify the delivery date?" });
    expect((await getMessages(await req(), created.id)).status).toBe(401);
    expect((await getMessages(await req("creator-2"), created.id)).status).toBe(403);
    expect((await getMessages(await req("reviewer-2"), created.id)).status).toBe(403);
    const detail = (await (await getRequest(await req("creator-1"), created.id)).json()).data;
    expect(detail.messages).toHaveLength(2);
    expect(detail.messages[0]).toMatchObject({ requestId: created.id, senderId: "reviewer-1", content: "Could you clarify the delivery date?" });
    expect(detail.activityHistory.filter((item: { action: string }) => item.action === "MESSAGE_SENT")).toHaveLength(2);
    const creatorNotifications = (await (await listNotifications(await req("creator-1"))).json()).data;
    const managerNotifications = (await (await listNotifications(await req("reviewer-1"))).json()).data;
    expect(creatorNotifications.some((item: { requestId: string }) => item.requestId === created.id)).toBe(true);
    expect(managerNotifications.some((item: { requestId: string }) => item.requestId === created.id)).toBe(true);
    await transitionRequest(await req("reviewer-1", {}), created.id, "APPROVED");
    expect((await (await listNotifications(await req("creator-1"))).json()).data.some((item: { message: string }) => item.message.includes("approved"))).toBe(true);
  });
  it("rejects invalid manager assignments, department mismatches and missing rejection reasons", async () => {
    const invalidManager = await createRequest(await req("creator-1", { ...payload, assignedManagerId: "typed-manager@example.com" }));
    const wrongDepartment = await createRequest(await req("creator-1", { ...payload, departmentId: "dept-finance" }));
    expect(invalidManager.status).toBe(400);
    expect(wrongDepartment.status).toBe(400);
    const row = (await (await createRequest(await req("creator-1", payload))).json()).data;
    await transitionRequest(await req("creator-1", {}), row.id, "SUBMITTED");
    expect((await rejectRequest(await req("reviewer-1", {}), row.id)).status).toBe(400);
  });

  it("does not notify a manager about a Draft that is intentionally absent from their review queue", async () => {
    const created = (await (await createRequest(await req("creator-1", payload))).json()).data;
    const reassigned = await reassignRequest(await req("admin-1", { assignedManagerId: "reviewer-2", departmentId: "dept-finance" }), created.id);
    expect(reassigned.status).toBe(200);
    expect((await (await listRequests(await req("reviewer-2"))).json()).data.some((row: { id: string }) => row.id === created.id)).toBe(false);
    expect((await (await listNotifications(await req("reviewer-2"))).json()).data.some((item: { requestId: string }) => item.requestId === created.id)).toBe(false);
    expect((await (await listNotifications(await req("creator-1"))).json()).data.some((item: { requestId: string }) => item.requestId === created.id)).toBe(true);
    expect((await transitionRequest(await req("creator-1", {}), created.id, "SUBMITTED")).status).toBe(200);
    expect((await (await listRequests(await req("reviewer-2"))).json()).data.some((row: { id: string }) => row.id === created.id)).toBe(true);
    expect((await (await listNotifications(await req("reviewer-2"))).json()).data.some((item: { requestId: string }) => item.requestId === created.id)).toBe(true);
  });
  it("allows Admins to add users and departments but blocks non-Admins", async () => {
    const denied = await adminDepartments(await req("creator-1", { name: "Research" }));
    expect(denied.status).toBe(403);
    const department = await adminDepartments(await req("admin-1", { name: "Research" }));
    expect(department.status).toBe(201);
    const departmentId = (await department.json()).data.id;
    const user = await adminUsers(await req("admin-1", { name: "Research Manager", email: "research.manager@requestflow.demo", role: "REVIEWER", departmentId }));
    expect(user.status).toBe(201);
    const userData = (await user.json()).data;
    expect(userData.role).toBe("REVIEWER");
    expect(userData.departmentId).toBe(departmentId);
  });
});
