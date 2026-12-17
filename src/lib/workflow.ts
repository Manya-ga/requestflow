import type { Role, Status } from "./types";

/** Single policy table for every persisted status change. */
const allowedTransitions: Record<Status, Partial<Record<Role, readonly Status[]>>> = {
  DRAFT: { CREATOR: ["SUBMITTED", "CANCELLED"] },
  SUBMITTED: { CREATOR: ["CANCELLED"], REVIEWER: ["UNDER_REVIEW", "APPROVED", "REJECTED"] },
  UNDER_REVIEW: { CREATOR: ["CANCELLED"], REVIEWER: ["APPROVED", "REJECTED"] },
  APPROVED: { DEPARTMENT_HANDLER: ["PROCESSING"] },
  REJECTED: { CREATOR: ["CANCELLED"] },
  PROCESSING: { DEPARTMENT_HANDLER: ["ON_HOLD", "FULFILLED"] },
  ON_HOLD: { DEPARTMENT_HANDLER: ["PROCESSING"] },
  FULFILLED: {},
  CANCELLED: {},
};

export function validateStatusTransition(from: Status, to: Status, role: Role): string | null {
  if (allowedTransitions[from][role]?.includes(to)) return null;
  if (from === "CANCELLED" || from === "FULFILLED") return `${from[0]}${from.slice(1).toLowerCase()} requests are terminal and cannot be changed.`;
  if (from === "APPROVED" && to === "CANCELLED") return "Approved requests cannot be cancelled.";
  if ((to === "APPROVED" || to === "REJECTED") && role !== "REVIEWER") return "Only the assigned manager can approve or reject submitted requests.";
  if ((to === "APPROVED" || to === "REJECTED") && from !== "SUBMITTED" && from !== "UNDER_REVIEW") return "Only submitted requests can be approved or rejected.";
  if ((to === "PROCESSING" || to === "ON_HOLD" || to === "FULFILLED") && role !== "DEPARTMENT_HANDLER") return "Only the assigned Department Handler can update fulfillment.";
  if (to === "SUBMITTED" && role !== "CREATOR") return "Only Creators can submit requests.";
  return `Cannot change a ${from.toLowerCase()} request to ${to.toLowerCase()} as ${role.toLowerCase()}.`;
}
