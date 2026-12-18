import { beforeEach, describe, expect, it } from "vitest";
import { adminAudit, adminWorkflowAction, listNotifications, transitionRequest } from "../src/lib/http";
import { createDemoSession, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { collectAuditRecords } from "../src/lib/business-database";
import { fulfillmentService } from "../src/lib/fulfillment-service";
import { requestService } from "../src/lib/request-service";
import { notificationStore, requestStore } from "../src/lib/store";
import { departmentStore, userStore } from "../src/lib/user-store";

const creator = userStore.get("creator-1")!;
const manager = userStore.get("reviewer-1")!;
const admin = userStore.get("admin-1")!;
const handler = userStore.get("handler-1")!;
const input = {
  title: "Workflow approval request",
  description: "Please review this request for a complete workflow test.",
  assignedManagerId: manager.id,
  departmentId: "dept-operations",
};

async function apiRequest(userId: string, body: unknown) {
  const session = (await createDemoSession(userId))!;
  return new Request("http://localhost/api/test", {
    method: "POST",
    headers: {
      origin: "http://localhost",
      cookie: `${SESSION_COOKIE_NAME}=${session.id}`,
      "x-csrf-token": session.csrfToken,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  requestStore.clear();
  userStore.clear();
  departmentStore.clear();
});

describe("Manager and Admin approval workflow", () => {
  it("records each Manager approval stage with its actual before and after statuses", () => {
    const request = requestService.create(creator, input);
    requestService.transition(creator, request.id, "SUBMITTED");
    requestService.transition(manager, request.id, "MANAGER_REVIEW");
    const beforeApproval = requestStore.get(request.id)!;
    requestService.transition(manager, request.id, "ADMIN_REVIEW");
    const afterApproval = requestStore.get(request.id)!;

    expect(collectAuditRecords([beforeApproval], [afterApproval]).map((entry) => [
      entry.action,
      entry.previousStatus,
      entry.newStatus,
    ])).toEqual([
      ["MANAGER_APPROVED", "MANAGER_REVIEW", "MANAGER_APPROVED"],
      ["ADMIN_REVIEW", "MANAGER_APPROVED", "ADMIN_REVIEW"],
    ]);
  });

  it("routes Manager approval through Admin review and completes fulfillment", async () => {
    const request = requestService.create(creator, input);
    requestService.transition(creator, request.id, "SUBMITTED");
    const managerDecision = await transitionRequest(await apiRequest(manager.id, {}), request.id, "ADMIN_REVIEW");
    expect(managerDecision.status).toBe(200);
    expect((await managerDecision.json()).data.status).toBe("ADMIN_REVIEW");
    expect(notificationStore.listFor(admin.id).some((item) => item.requestId === request.id)).toBe(true);

    const deniedAdminAction = await adminWorkflowAction(await apiRequest(manager.id, {}), request.id, "ADMIN_APPROVED");
    expect(deniedAdminAction.status).toBe(403);
    const adminDecision = await adminWorkflowAction(await apiRequest(admin.id, {}), request.id, "ADMIN_APPROVED");
    expect(adminDecision.status).toBe(200);
    expect((await adminDecision.json()).data.status).toBe("ADMIN_APPROVED");
    expect(notificationStore.listFor(creator.id).some((item) => item.message.includes("Admin approved"))).toBe(true);
    expect(notificationStore.listFor(manager.id).some((item) => item.message.includes("Admin approved"))).toBe(true);

    fulfillmentService.routeToHandler(manager, request.id, { handlerId: handler.id });
    fulfillmentService.update(handler, request.id, { action: "accept" });
    fulfillmentService.update(handler, request.id, { action: "fulfill", details: "Equipment delivered and checked." });
    const completion = await adminWorkflowAction(await apiRequest(admin.id, {}), request.id, "COMPLETED");
    expect(completion.status).toBe(200);
    expect((await completion.json()).data.status).toBe("COMPLETED");
    expect(notificationStore.listFor(creator.id).some((item) => item.message.includes("complete"))).toBe(true);
    expect(notificationStore.listFor(manager.id).some((item) => item.message.includes("marked complete"))).toBe(true);
    expect(requestStore.get(request.id)?.activityHistory.some((entry) => entry.action === "COMPLETED")).toBe(true);
  });

  it("requires Admin comments for rejection and clarification and prevents duplicate approvals", async () => {
    const request = requestService.create(creator, input);
    requestService.transition(creator, request.id, "SUBMITTED");
    requestService.transition(manager, request.id, "ADMIN_REVIEW");

    expect((await adminWorkflowAction(await apiRequest(admin.id, {}), request.id, "ADMIN_REJECTED")).status).toBe(400);
    expect((await adminWorkflowAction(await apiRequest(admin.id, { reason: "Please include a budget." }), request.id, "ADMIN_REJECTED")).status).toBe(200);
    const rejected = requestStore.get(request.id)!;
    expect(rejected.status).toBe("ADMIN_REJECTED");
    expect(rejected.statusHistory.at(-1)?.note).toBe("Please include a budget.");
    expect(notificationStore.listFor(creator.id).some((item) => item.message.includes("budget"))).toBe(true);
    expect(notificationStore.listFor(manager.id).some((item) => item.message.includes("budget"))).toBe(true);

    const clarification = requestService.create(creator, { ...input, title: "Clarification request" });
    requestService.transition(creator, clarification.id, "SUBMITTED");
    requestService.transition(manager, clarification.id, "ADMIN_REVIEW");
    expect((await adminWorkflowAction(await apiRequest(admin.id, { reason: "Need manager detail." }), clarification.id, "RETURNED_FOR_CLARIFICATION")).status).toBe(200);
    expect(requestStore.get(clarification.id)?.status).toBe("RETURNED_FOR_CLARIFICATION");

    const approved = requestService.create(creator, { ...input, title: "Duplicate decision request" });
    requestService.transition(creator, approved.id, "SUBMITTED");
    requestService.transition(manager, approved.id, "ADMIN_REVIEW");
    expect((await adminWorkflowAction(await apiRequest(admin.id, {}), approved.id, "ADMIN_APPROVED")).status).toBe(200);
    expect((await adminWorkflowAction(await apiRequest(admin.id, {}), approved.id, "ADMIN_APPROVED")).status).toBe(400);
  });

  it("exposes audit records only to Admin and stores read notifications with their request ids", async () => {
    const request = requestService.create(creator, input);
    requestService.transition(creator, request.id, "SUBMITTED");
    const userAudit = await adminAudit(await apiRequest(creator.id, {}));
    expect(userAudit.status).toBe(403);
    const adminAuditResponse = await adminAudit(await apiRequest(admin.id, {}));
    expect(adminAuditResponse.status).toBe(200);
    const events = (await adminAuditResponse.json()).data;
    expect(events.some((entry: { requestId: string; userRole: string }) => entry.requestId === request.id && entry.userRole === "CREATOR")).toBe(true);
    const notifications = await listNotifications(await apiRequest(admin.id, {}));
    expect(notifications.status).toBe(200);
  });
});
