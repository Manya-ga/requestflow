import { randomUUID } from "node:crypto";
import { requireAdmin, requireAssignedHandler, requireAssignedManager, requireRequestOwner } from "./authorization";
import { RequestServiceError } from "./request-service-error";
import { notificationStore, requestStore } from "./store";
import { departmentStore, userStore } from "./user-store";
import type { Request, User } from "./types";
import { validateStatusTransition } from "./workflow";
import type { z } from "zod";
import type { fulfillmentActionSchema, routeToHandlerSchema } from "./schemas";
type RouteInput = z.infer<typeof routeToHandlerSchema>;
type FulfillmentInput = z.infer<typeof fulfillmentActionSchema>;
const event = (actorId: string, action: string, details?: string) => ({ id: randomUUID(), actorId, action, timestamp: new Date().toISOString(), ...(details ? { details } : {}) });
const notify = (userId: string, request: Request, message: string) => notificationStore.add({ id: randomUUID(), userId, requestId: request.id, message, createdAt: new Date().toISOString() });
function transition(current: Request, role: User["role"], target: Request["status"], actor: User, details?: string): Request {
  const problem = validateStatusTransition(current.status, target, role);
  if (problem) throw new RequestServiceError(problem, 400);
  const now = new Date().toISOString();
  const updated = { ...current, status: target, updatedAt: now, statusHistory: [...current.statusHistory, { status: target, changedBy: actor.id, changedAt: now, ...(details ? { note: details } : {}) }], activityHistory: [...current.activityHistory, event(actor.id, target, details)] };
  if (!requestStore.updateIfStatus(current.id, current.status, updated)) throw new RequestServiceError("The request changed while this action was being processed. Refresh and try again.", 409);
  return updated;
}
export const fulfillmentService = {
  routeToHandler(actor: User, id: string, input: RouteInput): Request {
    const request = requestStore.get(id);
    if (!request) throw new RequestServiceError("Request not found.", 404);
    if (actor.role === "REVIEWER") { requireAssignedManager(actor, request); if (!["APPROVED", "ADMIN_APPROVED"].includes(request.status)) throw new RequestServiceError("Managers can forward only Admin-approved requests.", 400); } else { requireAdmin(actor); if (!["APPROVED", "ADMIN_APPROVED", "IN_PROGRESS", "PROCESSING", "ON_HOLD"].includes(request.status)) throw new RequestServiceError("Admin can assign a handler only to approved or active fulfillment requests.", 400); }
    const handler = userStore.get(input.handlerId);
    if (!handler || handler.role !== "DEPARTMENT_HANDLER" || handler.active === false || handler.departmentId !== request.departmentId) throw new RequestServiceError("Choose an active registered Department Handler in the request department.", 400);
    const now = new Date().toISOString();
    const updated = { ...request, assignedHandlerId: handler.id, expectedCompletionDate: input.expectedCompletionDate, updatedAt: now, handlerAssignmentHistory: [...(request.handlerAssignmentHistory ?? []), { id: randomUUID(), fromHandlerId: request.assignedHandlerId ?? null, toHandlerId: handler.id, changedBy: actor.id, changedAt: now }], activityHistory: [...request.activityHistory, event(actor.id, "DEPARTMENT_HANDLER_ASSIGNED", `${handler.name} · ${departmentStore.get(request.departmentId)?.name ?? request.departmentId}`)] };
    if (!requestStore.updateIfStatus(id, request.status, updated)) throw new RequestServiceError("The request changed while it was being routed. Refresh and try again.", 409);
    notify(handler.id, updated, `An approved request was assigned to you: ${request.title}`);
    notify(request.createdBy, updated, `Your approved request was routed to ${handler.name}.`);
    return updated;
  },
  update(actor: User, id: string, input: FulfillmentInput): Request {
    const current = requestStore.get(id);
    if (!current) throw new RequestServiceError("Request not found.", 404);
    requireAssignedHandler(actor, current);
    let updated: Request;
    if (input.action === "accept") {
      updated = transition(current, actor.role, "IN_PROGRESS", actor, "Department handler accepted responsibility.");
    } else if (input.action === "resume") {
      updated = transition(current, actor.role, "IN_PROGRESS", actor, "Work resumed.");
    } else if (input.action === "on_hold") {
      updated = transition(current, actor.role, "ON_HOLD", actor, input.reason);
    } else if (input.action === "fulfill") {
      updated = transition(current, actor.role, "FULFILLED", actor, input.details);
      updated = { ...updated, completionDetails: input.details };
      requestStore.updateIfStatus(id, "FULFILLED", updated);
    } else {
      if (!["IN_PROGRESS", "PROCESSING", "ON_HOLD"].includes(current.status)) throw new RequestServiceError("Progress can only be added after a handler accepts the request.", 400);
      const now = new Date().toISOString();
      updated = { ...current, ...(input.expectedCompletionDate ? { expectedCompletionDate: input.expectedCompletionDate } : {}), updatedAt: now, activityHistory: [...current.activityHistory, event(actor.id, "PROGRESS_UPDATE", input.note)] };
      if (!requestStore.updateIfStatus(id, current.status, updated)) throw new RequestServiceError("The request changed while progress was being saved.", 409);
    }
    notify(current.createdBy, updated, input.action === "fulfill" ? `Your request was marked fulfilled: ${current.title}` : `Fulfillment update for “${current.title}”.`);
    notify(current.assignedManagerId, updated, `Fulfillment update for “${current.title}”.`);
    return updated;
  },
  confirmReceipt(actor: User, id: string): Request {
    const current = requestStore.get(id);
    if (!current) throw new RequestServiceError("Request not found.", 404);
    if (actor.role !== "CREATOR") throw new RequestServiceError("Only the request Creator can confirm receipt.", 403);
    requireRequestOwner(actor, current);
    if (current.status !== "FULFILLED") throw new RequestServiceError("Receipt can only be confirmed for fulfilled requests.", 400);
    if (current.receiptConfirmedAt) throw new RequestServiceError("Receipt has already been confirmed.", 400);
    const now = new Date().toISOString();
    const updated = { ...current, receiptConfirmedAt: now, updatedAt: now, activityHistory: [...current.activityHistory, event(actor.id, "RECEIPT_CONFIRMED", "Creator confirmed receipt.")] };
    if (!requestStore.updateIfStatus(id, "FULFILLED", updated)) throw new RequestServiceError("The request changed while receipt was being confirmed.", 409);
    if (current.assignedHandlerId) notify(current.assignedHandlerId, updated, `The Creator confirmed receipt: ${current.title}`);
    notify(current.assignedManagerId, updated, `Receipt confirmed for “${current.title}”.`);
    return updated;
  },
};
