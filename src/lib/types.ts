export type Role = "CREATOR" | "REVIEWER" | "DEPARTMENT_HANDLER" | "ADMIN";
export type Status = "DRAFT" | "SUBMITTED" | "MANAGER_REVIEW" | "MANAGER_APPROVED" | "MANAGER_REJECTED" | "UNDER_REVIEW" | "ADMIN_REVIEW" | "APPROVED" | "ADMIN_APPROVED" | "REJECTED" | "ADMIN_REJECTED" | "RETURNED_FOR_CLARIFICATION" | "IN_PROGRESS" | "PROCESSING" | "ON_HOLD" | "FULFILLED" | "COMPLETED" | "CANCELLED";

export interface User {
  readonly id: string;
  readonly role: Role;
  readonly name: string;
  readonly email?: string;
  readonly departmentId?: string;
  readonly active?: boolean;
}
export interface Department { id: string; name: string; createdAt: string }
export interface RequestHistoryEntry { status: Status; changedBy: string; changedAt: string; note?: string }
export interface ActivityEntry { id: string; actorId: string; action: string; timestamp: string; details?: string }
export interface Message { id: string; requestId: string; senderId: string; content: string; createdAt: string }
export interface HandlerAssignmentHistoryEntry { id: string; fromHandlerId: string | null; toHandlerId: string; changedBy: string; changedAt: string }
export interface AssignmentHistoryEntry { id: string; fromManagerId: string | null; toManagerId: string; fromDepartmentId: string | null; toDepartmentId: string; changedBy: string; changedAt: string }
export interface Request {
  id: string; title: string; description: string; status: Status; createdBy: string;
  assignedManagerId: string; departmentId: string; createdAt: string; updatedAt: string;
  rejectionReason?: string; category?: string; priority?: "LOW" | "NORMAL" | "HIGH" | "URGENT"; assignedHandlerId?: string; expectedCompletionDate?: string; completionDetails?: string; receiptConfirmedAt?: string; statusHistory: RequestHistoryEntry[];
  activityHistory: ActivityEntry[]; assignmentHistory: AssignmentHistoryEntry[]; handlerAssignmentHistory?: HandlerAssignmentHistoryEntry[]; messages: Message[];
}
export interface Notification { id: string; userId: string; requestId: string; message: string; createdAt: string; readAt?: string }
