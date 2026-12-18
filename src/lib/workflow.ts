import type { Role, Status } from "./types";

/** Single policy table for every persisted status change. */
const allowedTransitions: Record<Status, Partial<Record<Role, readonly Status[]>>> = {
  DRAFT: { CREATOR: ["SUBMITTED", "CANCELLED"] },
  SUBMITTED: { CREATOR: ["CANCELLED"], REVIEWER: ["MANAGER_REVIEW", "UNDER_REVIEW", "ADMIN_REVIEW", "APPROVED", "REJECTED", "MANAGER_REJECTED"] },
  MANAGER_REVIEW: { CREATOR: ["CANCELLED"], REVIEWER: ["ADMIN_REVIEW", "APPROVED", "REJECTED", "MANAGER_REJECTED"] },
  MANAGER_APPROVED: {},
  MANAGER_REJECTED: { CREATOR: ["CANCELLED", "SUBMITTED"] },
  UNDER_REVIEW: { CREATOR: ["CANCELLED"], REVIEWER: ["ADMIN_REVIEW", "APPROVED", "REJECTED", "MANAGER_REJECTED"] },
  ADMIN_REVIEW: { ADMIN: ["ADMIN_APPROVED", "ADMIN_REJECTED", "RETURNED_FOR_CLARIFICATION"] },
  APPROVED: { DEPARTMENT_HANDLER: ["IN_PROGRESS", "PROCESSING"] },
  ADMIN_APPROVED: { DEPARTMENT_HANDLER: ["IN_PROGRESS", "PROCESSING"] },
  REJECTED: { CREATOR: ["CANCELLED", "SUBMITTED"] },
  ADMIN_REJECTED: { CREATOR: ["CANCELLED", "SUBMITTED"] },
  RETURNED_FOR_CLARIFICATION: { REVIEWER: ["MANAGER_REVIEW", "UNDER_REVIEW", "ADMIN_REVIEW", "REJECTED", "MANAGER_REJECTED"] },
  IN_PROGRESS: { DEPARTMENT_HANDLER: ["ON_HOLD", "FULFILLED"] },
  PROCESSING: { DEPARTMENT_HANDLER: ["ON_HOLD", "FULFILLED"] },
  ON_HOLD: { DEPARTMENT_HANDLER: ["IN_PROGRESS", "PROCESSING"] },
  FULFILLED: { ADMIN: ["COMPLETED"] },
  COMPLETED: {},
  CANCELLED: {},
};

export function validateStatusTransition(from: Status, to: Status, role: Role): string | null {
  if (allowedTransitions[from][role]?.includes(to)) return null;
  if (from === "CANCELLED" || from === "COMPLETED" || (from === "FULFILLED" && to !== "COMPLETED")) return `${from[0]}${from.slice(1).toLowerCase()} requests are terminal and cannot be changed.`;
  if (from === "APPROVED" && to === "CANCELLED") return "Approved requests cannot be cancelled.";
  if ((to === "APPROVED" || to === "ADMIN_REVIEW" || to === "REJECTED" || to === "MANAGER_REVIEW" || to === "MANAGER_REJECTED") && role !== "REVIEWER") return "Only the assigned manager can approve or reject submitted requests.";
  if ((to === "ADMIN_APPROVED" || to === "ADMIN_REJECTED" || to === "RETURNED_FOR_CLARIFICATION" || to === "COMPLETED") && role !== "ADMIN") return "Only an Admin can review or complete this request.";
  if ((to === "APPROVED" || to === "ADMIN_REVIEW" || to === "REJECTED" || to === "MANAGER_REVIEW" || to === "MANAGER_REJECTED") && !["SUBMITTED", "MANAGER_REVIEW", "UNDER_REVIEW", "RETURNED_FOR_CLARIFICATION"].includes(from)) return "Only submitted requests can be approved or rejected.";
  if ((to === "PROCESSING" || to === "IN_PROGRESS" || to === "ON_HOLD" || to === "FULFILLED") && role !== "DEPARTMENT_HANDLER") return "Only the assigned Department Handler can update fulfillment.";
  if (to === "SUBMITTED" && role !== "CREATOR") return "Only Creators can submit requests.";
  return `Cannot change a ${from.toLowerCase()} request to ${to.toLowerCase()} as ${role.toLowerCase()}.`;
}
