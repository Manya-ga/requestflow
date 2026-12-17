import { randomUUID } from "node:crypto";
import { requireAdmin, requireAssignedManager, requireCreator, requireReviewer, requireRequestOwner } from "./authorization";
import type { CreateRequestInput } from "./schemas";
import { requestStore, notificationStore } from "./store";
import { departmentStore, userStore } from "./user-store";
import type { ActivityEntry, Request, Status, User } from "./types";
import { validateStatusTransition } from "./workflow";
import { RequestServiceError } from "./request-service-error";
const actorName = (id: string) => userStore.get(id)?.name ?? id;
const activity = (actorId: string, action: string, details?: string): ActivityEntry => ({ id: randomUUID(), actorId, action, timestamp: new Date().toISOString(), ...(details ? { details } : {}) });
const notify = (userId: string, request: Request, message: string) => notificationStore.add({ id: randomUUID(), userId, requestId: request.id, message, createdAt: new Date().toISOString() });
function validateAssignment(managerId: string, departmentId: string) {
  const manager = userStore.get(managerId);
  if (!manager || manager.role !== "REVIEWER" || manager.active === false) throw new RequestServiceError("Choose an active registered manager.", 400);
  if (manager.departmentId !== departmentId || !departmentStore.get(departmentId)) throw new RequestServiceError("The selected manager must belong to the selected department.", 400);
  return manager;
}
export const requestService = {
  create(user: User, input: CreateRequestInput): Request {
    requireCreator(user);
    const manager = validateAssignment(input.assignedManagerId, input.departmentId);
    const now = new Date().toISOString();
    const request: Request = { id: `REQ-${randomUUID().toUpperCase()}`, title: input.title, description: input.description, category: input.category ?? "General", priority: input.priority ?? "NORMAL", assignedManagerId: manager.id, departmentId: input.departmentId, status: "DRAFT", createdBy: user.id, createdAt: now, updatedAt: now, statusHistory: [{ status: "DRAFT", changedBy: user.id, changedAt: now }], activityHistory: [activity(user.id, "REQUEST_CREATED", "Created as a draft"), activity(user.id, "MANAGER_ASSIGNED", `Assigned to ${manager.name} (${departmentStore.get(input.departmentId)?.name})`)], handlerAssignmentHistory: [], assignmentHistory: [{ id: randomUUID(), fromManagerId: null, toManagerId: manager.id, fromDepartmentId: null, toDepartmentId: input.departmentId, changedBy: user.id, changedAt: now }], messages: [] };
    if (!requestStore.insert(request)) throw new RequestServiceError("Could not allocate a request ID.", 500);
    return request;
  },
  listAccessible(user: User): Request[] {
    return requestStore.list().filter((request) => user.role === "CREATOR" ? request.createdBy === user.id : user.role === "ADMIN" ? true : user.role === "DEPARTMENT_HANDLER" ? request.assignedHandlerId === user.id && ["APPROVED", "PROCESSING", "ON_HOLD", "FULFILLED"].includes(request.status) : request.assignedManagerId === user.id && request.statusHistory.some((entry) => entry.status === "SUBMITTED"));
  },
  getAccessible(user: User, id: string): Request {
    const request = requestStore.get(id);
    if (!request) throw new RequestServiceError("Request not found.", 404);
    if (user.role === "CREATOR" && request.createdBy !== user.id) throw new RequestServiceError("You can only view requests you created.", 403);
    if (user.role === "REVIEWER" && (request.assignedManagerId !== user.id || !request.statusHistory.some((entry) => entry.status === "SUBMITTED"))) throw new RequestServiceError("Request not found.", 404);
    if (user.role === "DEPARTMENT_HANDLER" && request.assignedHandlerId !== user.id) throw new RequestServiceError("Request not found.", 404);
    return request;
  },
  updateDraft(user: User, id: string, input: CreateRequestInput): Request {
    requireCreator(user);
    const current = requestStore.get(id);
    if (!current) throw new RequestServiceError("Request not found.", 404);
    requireRequestOwner(user, current);
    if (current.status !== "DRAFT") throw new RequestServiceError("Only draft requests can be edited.", 400);
    const manager = validateAssignment(input.assignedManagerId, input.departmentId);
    const now = new Date().toISOString();
    const assignmentChanged = current.assignedManagerId !== manager.id || current.departmentId !== input.departmentId;
    const assignmentHistory = current.assignmentHistory ?? [];
    const updated = {
      ...current, title: input.title, description: input.description, category: input.category ?? "General", priority: input.priority ?? "NORMAL", assignedManagerId: manager.id, departmentId: input.departmentId, updatedAt: now,
      activityHistory: [...current.activityHistory, activity(user.id, "DRAFT_UPDATED", assignmentChanged ? `Assigned to ${manager.name}` : undefined)],
      assignmentHistory: assignmentChanged ? [...assignmentHistory, { id: randomUUID(), fromManagerId: current.assignedManagerId, toManagerId: manager.id, fromDepartmentId: current.departmentId, toDepartmentId: input.departmentId, changedBy: user.id, changedAt: now }] : assignmentHistory,
    };
    if (!requestStore.updateIfStatus(id, "DRAFT", updated)) throw new RequestServiceError("This request changed while it was being edited. Refresh and try again.", 409);
    return updated;
  },
  transition(user: User, id: string, target: Status, rejectionReason?: string): Request {
    const reviewerAction = target === "UNDER_REVIEW" || target === "APPROVED" || target === "REJECTED";
    if (reviewerAction) requireReviewer(user); else requireCreator(user);
    const current = requestStore.get(id);
    if (!current) throw new RequestServiceError("Request not found.", 404);
    if (user.role === "CREATOR") requireRequestOwner(user, current);
    if (reviewerAction) requireAssignedManager(user, current);
    const transitionError = validateStatusTransition(current.status, target, user.role);
    if (transitionError) throw new RequestServiceError(transitionError, 400);
    if (target === "REJECTED" && !rejectionReason) throw new RequestServiceError("A rejection reason is required.", 400);
    const now = new Date().toISOString();
    const updated: Request = { ...current, status: target, updatedAt: now, ...(target === "REJECTED" ? { rejectionReason } : {}), statusHistory: [...current.statusHistory, { status: target, changedBy: user.id, changedAt: now, ...(target === "REJECTED" ? { note: rejectionReason } : {}) }], activityHistory: [...current.activityHistory, activity(user.id, target, rejectionReason)] };
    if (!requestStore.updateIfStatus(id, current.status, updated)) throw new RequestServiceError("This request changed while the action was being processed. Refresh and try again.", 409);
    if (target === "SUBMITTED") notify(current.assignedManagerId, updated, `${actorName(user.id)} assigned a request to you: ${current.title}`);
    if (target === "APPROVED" || target === "REJECTED") notify(current.createdBy, updated, `Your request “${current.title}” was ${target.toLowerCase()}${target === "REJECTED" ? `: ${rejectionReason}` : "."}`);
    return updated;
  },
  reassign(admin: User, id: string, assignedManagerId: string, departmentId: string): Request {
    requireAdmin(admin);
    const current = requestStore.get(id);
    if (!current) throw new RequestServiceError("Request not found.", 404);
    if (current.status === "APPROVED" || current.status === "CANCELLED") throw new RequestServiceError("Approved or cancelled requests cannot be reassigned.", 400);
    const manager = validateAssignment(assignedManagerId, departmentId);
    if (current.assignedManagerId === assignedManagerId && current.departmentId === departmentId) return current;
    const now = new Date().toISOString();
    const updated = { ...current, assignedManagerId, departmentId, updatedAt: now, activityHistory: [...current.activityHistory, activity(admin.id, "REQUEST_REASSIGNED", `Assigned to ${manager.name} (${departmentStore.get(departmentId)?.name})`)], assignmentHistory: [...(current.assignmentHistory ?? []), { id: randomUUID(), fromManagerId: current.assignedManagerId, toManagerId: assignedManagerId, fromDepartmentId: current.departmentId, toDepartmentId: departmentId, changedBy: admin.id, changedAt: now }] };
    if (!requestStore.update(id, updated)) throw new RequestServiceError("Request changed while it was being reassigned. Refresh and try again.", 409);
    const hasBeenSubmitted = updated.statusHistory.some((entry) => entry.status === "SUBMITTED");
    if (hasBeenSubmitted) notify(manager.id, updated, `A submitted request was assigned to you: ${updated.title}`);
    notify(updated.createdBy, updated, `Your request was reassigned to ${manager.name}.`);
    return updated;
  },
};
