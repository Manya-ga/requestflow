import { beforeEach, describe, expect, it } from "vitest";
import { fulfillmentActionSchema, routeToHandlerSchema } from "../src/lib/schemas";
import { requestService } from "../src/lib/request-service";
import { fulfillmentService } from "../src/lib/fulfillment-service";
import { collaborationService } from "../src/lib/collaboration-service";
import { requestStore, notificationStore } from "../src/lib/store";
import { userStore, departmentStore } from "../src/lib/user-store";
import { assignHandler, getMessages, updateFulfillment } from "../src/lib/http";
import { createDemoSession, SESSION_COOKIE_NAME } from "../src/lib/auth";

const creator = userStore.get("creator-1")!;
const manager = userStore.get("reviewer-1")!;
const handler = userStore.get("handler-1")!;
const otherHandler = userStore.get("handler-2")!;
const admin = userStore.get("admin-1")!;
const input = { title: "Equipment request", description: "Please provide equipment for the new team.", assignedManagerId: manager.id, departmentId: "dept-operations" };
async function apiRequest(userId?: string, body: unknown = {}, method = "POST") {
  const session = userId ? await createDemoSession(userId) : null;
  return new Request("http://localhost/api/requests/test/fulfillment", { method, headers: { origin: "http://localhost", "content-type": "application/json", ...(session ? { cookie: `${SESSION_COOKIE_NAME}=${session.id}`, "x-csrf-token": session.csrfToken } : {}) }, ...(method === "GET" ? {} : { body: JSON.stringify(body) }) });
}
function approvedRequest() {
  const row = requestService.create(creator, input);
  requestService.transition(creator, row.id, "SUBMITTED");
  requestService.transition(manager, row.id, "APPROVED");
  return fulfillmentService.routeToHandler(manager, row.id, { handlerId: handler.id });
}
beforeEach(() => { requestStore.clear(); userStore.clear(); departmentStore.clear(); });

describe("department fulfillment lifecycle", () => {
  it("validates route and fulfillment payloads, including required hold and completion details", () => {
    expect(routeToHandlerSchema.safeParse({ handlerId: "handler-1" }).success).toBe(true);
    expect(fulfillmentActionSchema.safeParse({ action: "on_hold", reason: "Waiting on parts" }).success).toBe(true);
    expect(fulfillmentActionSchema.safeParse({ action: "on_hold", reason: "x" }).success).toBe(false);
    expect(fulfillmentActionSchema.safeParse({ action: "fulfill", details: "Delivered asset #123" }).success).toBe(true);
    expect(fulfillmentActionSchema.safeParse({ action: "fulfill", details: " " }).success).toBe(false);
  });
  it("routes only approved requests to a registered handler in the request department", () => {
    const draft = requestService.create(creator, input);
    expect(() => fulfillmentService.routeToHandler(manager, draft.id, { handlerId: handler.id })).toThrow(/approved/i);
    const approved = requestService.create(creator, input);
    requestService.transition(creator, approved.id, "SUBMITTED");
    requestService.transition(manager, approved.id, "APPROVED");
    expect(() => fulfillmentService.routeToHandler(manager, approved.id, { handlerId: otherHandler.id })).toThrow(/department/i);
    expect(() => fulfillmentService.routeToHandler(creator, approved.id, { handlerId: handler.id })).toThrow(/Admins/i);
    const routed = fulfillmentService.routeToHandler(manager, approved.id, { handlerId: handler.id, expectedCompletionDate: "2026-12-31" });
    expect(routed.assignedHandlerId).toBe(handler.id);
    expect(routed.handlerAssignmentHistory).toMatchObject([{ fromHandlerId: null, toHandlerId: handler.id, changedBy: manager.id }]);
  });
  it("allows Admin to reassign an active handler and records the change", () => {
    const routed = approvedRequest();
    fulfillmentService.update(handler, routed.id, { action: "accept" });
    const backup = userStore.get("handler-4")!;
    const reassigned = fulfillmentService.routeToHandler(admin, routed.id, { handlerId: backup.id });
    expect(reassigned.assignedHandlerId).toBe(backup.id);
    expect(reassigned.handlerAssignmentHistory?.at(-1)).toMatchObject({ fromHandlerId: handler.id, toHandlerId: backup.id, changedBy: admin.id });
    expect(() => fulfillmentService.update(handler, routed.id, { action: "progress", note: "Old handler" })).toThrow(/assigned Department Handler/i);
  });
  it("supports accept, progress, hold, resume, fulfillment and receipt with audited history", () => {
    const row = approvedRequest();
    expect(() => fulfillmentService.update(otherHandler, row.id, { action: "accept" })).toThrow(/assigned Department Handler/i);
    expect(fulfillmentService.update(handler, row.id, { action: "accept" }).status).toBe("IN_PROGRESS");
    fulfillmentService.update(handler, row.id, { action: "progress", note: "Parts have been ordered.", expectedCompletionDate: "2027-01-05" });
    expect(fulfillmentService.update(handler, row.id, { action: "on_hold", reason: "Awaiting supplier delivery" }).status).toBe("ON_HOLD");
    expect(fulfillmentService.update(handler, row.id, { action: "resume" }).status).toBe("IN_PROGRESS");
    const fulfilled = fulfillmentService.update(handler, row.id, { action: "fulfill", details: "Laptop delivered, asset tag LT-44." });
    expect(fulfilled).toMatchObject({ status: "FULFILLED", completionDetails: "Laptop delivered, asset tag LT-44." });
    expect(() => fulfillmentService.update(handler, row.id, { action: "accept" })).toThrow(/terminal/i);
    const received = fulfillmentService.confirmReceipt(creator, row.id);
    expect(received.receiptConfirmedAt).toBeTruthy();
    expect(received.activityHistory.map((entry) => entry.action)).toEqual(expect.arrayContaining(["PROGRESS_UPDATE", "ON_HOLD", "FULFILLED", "RECEIPT_CONFIRMED"]));
    expect(notificationStore.listFor(handler.id).some((item) => item.message.includes("confirmed receipt"))).toBe(true);
    expect(() => fulfillmentService.confirmReceipt(creator, row.id)).toThrow(/already been confirmed/i);
  });
  it("protects messaging and fulfillment endpoints against unauthenticated and unrelated users", async () => {
    const row = approvedRequest();
    expect((await updateFulfillment(await apiRequest(undefined, { action: "accept" }), row.id)).status).toBe(401);
    expect((await getMessages(await apiRequest("handler-2"), row.id)).status).toBe(403);
    expect((await assignHandler(await apiRequest("creator-1", { handlerId: "handler-4" }), row.id)).status).toBe(403);
    expect(() => collaborationService.addMessage(otherHandler, row.id, "Not assigned.")).toThrow(/assigned Department Handler/i);
    const sent = collaborationService.addMessage(handler, row.id, "Delivery is scheduled.");
    expect(sent.messages.at(-1)).toMatchObject({ senderId: handler.id, content: "Delivery is scheduled." });
    expect(() => collaborationService.addMessage(admin, row.id, "Admin reply")).not.toThrow();
    const response = await getMessages(await apiRequest("creator-1", undefined, "GET"), row.id);
    expect(response.status).toBe(200);
    const history = (await response.json()).data;
    expect(history.some((message: { senderId: string }) => message.senderId === handler.id)).toBe(true);
  });
});
