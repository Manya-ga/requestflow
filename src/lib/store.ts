import type { Notification, Request, Status } from "./types";
const storeGlobal = globalThis as typeof globalThis & { __requestFlowRequests?: Map<string, Request>; __requestFlowNotifications?: Map<string, Notification> };
const rows = storeGlobal.__requestFlowRequests ?? (storeGlobal.__requestFlowRequests = new Map<string, Request>());
const notifications = storeGlobal.__requestFlowNotifications ?? (storeGlobal.__requestFlowNotifications = new Map<string, Notification>());
export const requestStore = {
  list(): Request[] { return [...rows.values()].map((request) => structuredClone(request)); },
  get(id: string): Request | undefined { const request = rows.get(id); return request ? structuredClone(request) : undefined; },
  insert(request: Request): boolean { if (rows.has(request.id)) return false; rows.set(request.id, structuredClone(request)); return true; },
  updateIfStatus(id: string, expectedStatus: Status, update: Request): boolean { const current = rows.get(id); if (!current || current.status !== expectedStatus) return false; rows.set(id, structuredClone(update)); return true; },
  update(id: string, update: Request): boolean { if (!rows.has(id)) return false; rows.set(id, structuredClone(update)); return true; },
  replaceAll(requests: Request[]) { rows.clear(); for (const request of requests) rows.set(request.id, structuredClone(request)); },
  clear() { rows.clear(); notifications.clear(); },
};
export const notificationStore = {
  add(notification: Notification) { notifications.set(notification.id, structuredClone(notification)); },
  listAll() { return [...notifications.values()].map((item) => structuredClone(item)); },
  replaceAll(items: Notification[]) { notifications.clear(); for (const item of items) notifications.set(item.id, structuredClone(item)); },
  listFor(userId: string) { return [...notifications.values()].filter((item) => item.userId === userId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((item) => structuredClone(item)); },
  markRead(userId: string, id: string) { const item = notifications.get(id); if (!item || item.userId !== userId) return false; notifications.set(id, { ...item, readAt: new Date().toISOString() }); return true; },
};
