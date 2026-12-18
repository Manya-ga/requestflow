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
const notifyAdmins = (request: Request, message: string) => {
  for (const admin of userStore.list().filter((user) => user.role === "ADMIN" && user.active !== false)) notify(admin.id, request, message);
};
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
    return requestStore.list().filter((request) => user.role === "CREATOR" ? request.createdBy === user.id : user.role === "ADMIN" ? true : user.role === "DEPARTMENT_HANDLER" ? request.assignedHandlerId === user.id && ["APPROVED", "ADMIN_APPROVED", "IN_PROGRESS", "PROCESSING", "ON_HOLD", "FULFILLED", "COMPLETED"].includes(request.status) : request.assignedManagerId === user.id && request.statusHistory.some((entry) => entry.status === "SUBMITTED"));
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
    if (!["DRAFT", "REJECTED", "MANAGER_REJECTED", "ADMIN_REJECTED"].includes(current.status)) throw new RequestServiceError("Only draft or rejected requests can be edited.", 400);
    const manager = validateAssignment(input.assignedManagerId, input.departmentId);
    const now = new Date().toISOString();
    const assignmentChanged = current.assignedManagerId !== manager.id || current.departmentId !== input.departmentId;
    const assignmentHistory = current.assignmentHistory ?? [];
    const updated = {
      ...current, title: input.title, description: input.description, category: input.category ?? "General", priority: input.priority ?? "NORMAL", assignedManagerId: manager.id, departmentId: input.departmentId, updatedAt: now,
      activityHistory: [...current.activityHistory, activity(user.id, "DRAFT_UPDATED", assignmentChanged ? `Assigned to ${manager.name}` : undefined)],
      assignmentHistory: assignmentChanged ? [...assignmentHistory, { id: randomUUID(), fromManagerId: current.assignedManagerId, toManagerId: manager.id, fromDepartmentId: current.departmentId, toDepartmentId: input.departmentId, changedBy: user.id, changedAt: now }] : assignmentHistory,
    };
    if (!requestStore.updateIfStatus(id, current.status, updated)) throw new RequestServiceError("This request changed while it was being edited. Refresh and try again.", 409);
    return updated;
  },
  transition(user: User, id: string, target: Status, rejectionReason?: string): Request {
    const reviewerAction = target === "UNDER_REVIEW" || target === "MANAGER_REVIEW" || target === "ADMIN_REVIEW" || target === "APPROVED" || target === "REJECTED" || target === "MANAGER_REJECTED";
    const adminAction = target === "ADMIN_APPROVED" || target === "ADMIN_REJECTED" || target === "RETURNED_FOR_CLARIFICATION" || target === "COMPLETED";
    if (reviewerAction) requireReviewer(user);
    else if (adminAction) requireAdmin(user);
    else requireCreator(user);
    const current = requestStore.get(id);
    if (!current) throw new RequestServiceError("Request not found.", 404);
    if (user.role === "CREATOR") requireRequestOwner(user, current);
    if (reviewerAction) requireAssignedManager(user, current);
    const transitionError = validateStatusTransition(current.status, target, user.role);
    if (transitionError) throw new RequestServiceError(transitionError, 400);
    if (["REJECTED", "MANAGER_REJECTED", "ADMIN_REJECTED", "RETURNED_FOR_CLARIFICATION"].includes(target) && !rejectionReason?.trim()) throw new RequestServiceError("A comment is required for this decision.", 400);
    const now = new Date().toISOString();
    const action = target === "ADMIN_REVIEW" ? "MANAGER_APPROVED" : target === "REJECTED" || target === "MANAGER_REJECTED" ? "MANAGER_REJECTED" : target;
    const statusEvents = target === "ADMIN_REVIEW"
      ? [{ status: "MANAGER_APPROVED" as const, changedBy: user.id, changedAt: now }, { status: target, changedBy: user.id, changedAt: now }]
      : [{ status: target, changedBy: user.id, changedAt: now, ...(rejectionReason ? { note: rejectionReason } : {}) }];
    const updated: Request = { ...current, status: target, updatedAt: now, ...(["REJECTED", "MANAGER_REJECTED", "ADMIN_REJECTED"].includes(target) ? { rejectionReason } : {}), statusHistory: [...current.statusHistory, ...statusEvents], activityHistory: [...current.activityHistory, activity(user.id, action, rejectionReason)] };
    if (!requestStore.updateIfStatus(id, current.status, updated)) throw new RequestServiceError("This request changed while the action was being processed. Refresh and try again.", 409);
    if (target === "SUBMITTED") notify(current.assignedManagerId, updated, `${actorName(user.id)} assigned a request to you: ${current.title}`);
    if (target === "ADMIN_REVIEW") notifyAdmins(updated, `Manager ${actorName(user.id)} approved ${current.id}: ${current.title}. Admin review is pending.`);
    if (target === "APPROVED") notify(current.createdBy, updated, `Your request “${current.title}” was approved.`);
    if (target === "REJECTED" || target === "MANAGER_REJECTED") {
      notify(current.createdBy, updated, `Your request “${current.title}” was rejected: ${rejectionReason}`);
      notifyAdmins(updated, `Manager ${actorName(user.id)} rejected ${current.id}: ${rejectionReason}`);
    }
    if (target === "ADMIN_APPROVED") {
      notify(current.createdBy, updated, `Admin approved your request “${current.title}”.`);
      notify(current.assignedManagerId, updated, `Admin approved ${current.id}: ${current.title}.`);
    }
    if (target === "ADMIN_REJECTED") {
      notify(current.createdBy, updated, `Admin rejected your request “${current.title}”: ${rejectionReason}`);
      notify(current.assignedManagerId, updated, `Admin rejected ${current.id}: ${rejectionReason}`);
    }
    if (target === "RETURNED_FOR_CLARIFICATION") {
      notify(current.assignedManagerId, updated, `Admin returned ${current.id} for clarification: ${rejectionReason}`);
      notify(current.createdBy, updated, `Your request needs clarification from its manager: ${rejectionReason}`);
    }
    if (target === "COMPLETED") {
      notify(current.createdBy, updated, `Your request “${current.title}” is complete.`);
      notify(current.assignedManagerId, updated, `Request ${current.id} has been marked complete by Admin.`);
    }
    return updated;
  },
  reassign(admin: User, id: string, assignedManagerId: string, departmentId: string): Request {
    requireAdmin(admin);
    const current = requestStore.get(id);
    if (!current) throw new RequestServiceError("Request not found.", 404);
    if (["APPROVED", "ADMIN_APPROVED", "CANCELLED", "COMPLETED"].includes(current.status)) throw new RequestServiceError("Approved, completed, or cancelled requests cannot be reassigned.", 400);
    const manager = validateAssignment(assignedManagerId, departmentId);
    if (current.assignedManagerId === assignedManagerId && current.departmentId === departmentId) return current;
    const now = new Date().toISOString();
    const updated = { ...current, assignedManagerId, departmentId, updatedAt: now, activityHistory: [...current.activityHistory, activity(admin.id, "REQUEST_REASSIGNED", `Assigned to ${manager.name} (${departmentStore.get(departmentId)?.name})`)], assignmentHistory: [...(current.assignmentHistory ?? []), { id: randomUUID(), fromManagerId: current.assignedManagerId, toManagerId: assignedManagerId, fromDepartmentId: current.departmentId, toDepartmentId: departmentId, changedBy: admin.id, changedAt: now }] };
    if (!requestStore.update(id, updated)) throw new RequestServiceError("Request changed while it was being reassigned. Refresh and try again.", 409);
    const hasBeenSubmitted = updated.statusHistory.some((entry) => entry.status === "SUBMITTED");
    if (hasBeenSubmitted) notify(manager.id, updated, `A submitted request was assigned to you: ${updated.title}`);
    notifyAdmins(updated, `Request ${updated.id} was reassigned to ${manager.name} by Admin.`);
    notify(updated.createdBy, updated, `Your request was reassigned to ${manager.name}.`);
    return updated;
  },
};
