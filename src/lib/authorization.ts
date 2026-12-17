import type { Request as RequestRecord, User } from "./types";
import { RequestServiceError } from "./request-service-error";
export function requireCreator(user: User): void { if (user.role !== "CREATOR") throw new RequestServiceError("Only Creators can perform this action.", 403); }
export function requireReviewer(user: User): void { if (user.role !== "REVIEWER") throw new RequestServiceError("Only Reviewers can perform this action.", 403); }
export function requireDepartmentHandler(user: User): void { if (user.role !== "DEPARTMENT_HANDLER") throw new RequestServiceError("Only Department Handlers can perform this action.", 403); }
export function requireAdmin(user: User): void { if (user.role !== "ADMIN") throw new RequestServiceError("Only Admins can perform this action.", 403); }
export function requireRequestOwner(user: User, request: RequestRecord): void { if (user.role === "CREATOR" && request.createdBy !== user.id) throw new RequestServiceError("You can only manage requests you created.", 403); }
export function requireAssignedHandler(user: User, request: RequestRecord): void { if (user.role !== "DEPARTMENT_HANDLER" || request.assignedHandlerId !== user.id) throw new RequestServiceError("Only the assigned Department Handler can update fulfillment.", 403); }
export function requireAssignedManager(user: User, request: RequestRecord): void { if (user.role !== "REVIEWER" || request.assignedManagerId !== user.id) throw new RequestServiceError("Only the assigned manager can review this request.", 403); }
