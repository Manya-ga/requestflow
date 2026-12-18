import { randomUUID } from "node:crypto";
import { requireAssignedHandler, requireAssignedManager, requireRequestOwner } from "./authorization";
import { notificationStore, requestStore } from "./store";
import { userStore } from "./user-store";
import type { Message, Request, User } from "./types";
import { RequestServiceError } from "./request-service-error";
function canAccessMessages(user: User, request: Request): void {
  if (user.role === "ADMIN") return;
  if (user.role === "CREATOR") { requireRequestOwner(user, request); return; }
  if (user.role === "REVIEWER") { requireAssignedManager(user, request); if (!request.statusHistory.some((entry) => entry.status === "SUBMITTED")) throw new RequestServiceError("Request not found.", 404); return; }
  requireAssignedHandler(user, request);
}
export const collaborationService = {
  listMessages(user: User, id: string): Message[] {
    const request = requestStore.get(id);
    if (!request) throw new RequestServiceError("Request not found.", 404);
    canAccessMessages(user, request);
    // Normalize pre-Message-model records that may remain in memory during a dev hot reload.
    return request.messages.map((message) => {
      const previous = message as Message & { body?: string };
      return { ...message, requestId: message.requestId ?? id, content: message.content ?? previous.body ?? "" };
    });
  },
  addMessage(user: User, id: string, content: string): Request {
    const request = requestStore.get(id);
    if (!request) throw new RequestServiceError("Request not found.", 404);
    canAccessMessages(user, request);
    if (user.role !== "CREATOR" && user.role !== "REVIEWER" && user.role !== "DEPARTMENT_HANDLER" && user.role !== "ADMIN") throw new RequestServiceError("You cannot send messages for this request.", 403);
    if (user.role === "ADMIN" && request.status === "DRAFT") throw new RequestServiceError("Messages are available after submission.", 400);
    if (user.role !== "ADMIN" && !["SUBMITTED", "UNDER_REVIEW", "REJECTED", "APPROVED", "PROCESSING", "ON_HOLD"].includes(request.status)) throw new RequestServiceError("Messages are available after submission while clarification is needed.", 400);
    const createdAt = new Date().toISOString();
    const message: Message = { id: randomUUID(), requestId: id, senderId: user.id, content, createdAt };
    const updated = { ...request, messages: [...request.messages, message], updatedAt: createdAt, activityHistory: [...request.activityHistory, { id: randomUUID(), actorId: user.id, action: "MESSAGE_SENT", timestamp: createdAt, details: content }] };
    if (!requestStore.updateIfStatus(id, request.status, updated)) throw new RequestServiceError("Request changed while the message was being sent. Refresh and try again.", 409);
    const recipients = new Set([request.createdBy, request.assignedManagerId, ...(request.assignedHandlerId ? [request.assignedHandlerId] : [])].filter((recipientId) => recipientId !== user.id));
    for (const recipientId of recipients) notificationStore.add({ id: randomUUID(), userId: recipientId, requestId: id, message: `${userStore.get(user.id)?.name ?? user.id} sent a message about “${request.title}”.`, createdAt });
    return updated;
  },
};
