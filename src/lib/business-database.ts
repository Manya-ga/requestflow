import { Pool, type PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { notificationStore, requestStore } from "./store";
import { departmentStore, userStore } from "./user-store";
import type { Department, Notification, Request, Role, Status, User } from "./types";

type JsonRow<T> = { id: string; data: T };
const poolGlobal = globalThis as typeof globalThis & { __requestFlowBusinessPool?: Pool; __requestFlowBusinessUrl?: string };

export class BusinessDatabaseUnavailableError extends Error {
  constructor() {
    super("Business data storage is unavailable. Check the PostgreSQL configuration and schema.");
    this.name = "BusinessDatabaseUnavailableError";
  }
}

function getPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new BusinessDatabaseUnavailableError();
  if (!poolGlobal.__requestFlowBusinessPool || poolGlobal.__requestFlowBusinessUrl !== connectionString) {
    poolGlobal.__requestFlowBusinessPool?.end().catch(() => undefined);
    poolGlobal.__requestFlowBusinessPool = new Pool({
      connectionString,
      max: 1,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 5_000,
      query_timeout: 8_000,
    });
    poolGlobal.__requestFlowBusinessUrl = connectionString;
  }
  return poolGlobal.__requestFlowBusinessPool;
}

function jsonData<T>(value: T | string): T {
  return typeof value === "string" ? JSON.parse(value) as T : value;
}

function auditActionMatches(action: string, status: Status): boolean {
  return action === status || (action === "REQUEST_CREATED" && status === "DRAFT");
}

export function collectAuditRecords(before: Request[], after: Request[]) {
  const priorById = new Map(before.map((request) => [request.id, request]));
  const records: Array<{
    id: string; requestId: string; userId: string; userRole: Role | "UNKNOWN";
    action: string; previousStatus: Status | null; newStatus: Status;
    occurredAt: string; comments: string | null;
  }> = [];
  for (const request of after) {
    const previous = priorById.get(request.id);
    const previousActivityIds = new Set(previous?.activityHistory.map((entry) => entry.id) ?? []);
    const newActivities = request.activityHistory.filter((entry) => !previousActivityIds.has(entry.id));
    const matchedActivityIds = new Set<string>();
    const oldStatusCount = previous?.statusHistory.length ?? 0;
    for (let index = oldStatusCount; index < request.statusHistory.length; index += 1) {
      const transition = request.statusHistory[index];
      const activityEntry = newActivities.find((entry) =>
        !matchedActivityIds.has(entry.id) &&
        entry.actorId === transition.changedBy &&
        entry.timestamp === transition.changedAt &&
        auditActionMatches(entry.action, transition.status),
      );
      if (activityEntry) matchedActivityIds.add(activityEntry.id);
      records.push({
        id: activityEntry?.id ?? randomUUID(),
        requestId: request.id,
        userId: transition.changedBy,
        userRole: userStore.get(transition.changedBy)?.role ?? "UNKNOWN",
        action: activityEntry?.action ?? transition.status,
        previousStatus: index > 0 ? request.statusHistory[index - 1].status : null,
        newStatus: transition.status,
        occurredAt: transition.changedAt,
        comments: transition.note ?? activityEntry?.details ?? null,
      });
    }
    for (const entry of newActivities) {
      if (matchedActivityIds.has(entry.id)) continue;
      records.push({
        id: entry.id,
        requestId: request.id,
        userId: entry.actorId,
        userRole: userStore.get(entry.actorId)?.role ?? "UNKNOWN",
        action: entry.action,
        previousStatus: previous?.status ?? null,
        newStatus: request.status,
        occurredAt: entry.timestamp,
        comments: entry.details ?? null,
      });
    }
  }
  return records;
}

async function writeAudit(client: PoolClient, before: Request[], after: Request[]) {
  for (const entry of collectAuditRecords(before, after)) {
    await client.query(
      `INSERT INTO requestflow_audit_logs
        (id, request_id, user_id, user_role, action, previous_status, new_status, occurred_at, comments)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO NOTHING`,
      [
        entry.id,
        entry.requestId,
        entry.userId,
        entry.userRole,
        entry.action,
        entry.previousStatus,
        entry.newStatus,
        entry.occurredAt,
        entry.comments,
      ],
    );
  }
}

async function persistSnapshot(client: PoolClient, previous: Request[]) {
  for (const department of departmentStore.list()) {
    await client.query(
      `INSERT INTO requestflow_departments (id, name, created_at) VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`,
      [department.id, department.name, department.createdAt],
    );
  }
  for (const user of userStore.list()) {
    await client.query(
      `INSERT INTO requestflow_users (id, name, email, password_hash, role, department_id, active)
       VALUES ($1, $2, $3, NULL, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name, email = EXCLUDED.email, role = EXCLUDED.role,
         department_id = EXCLUDED.department_id, active = EXCLUDED.active`,
      [user.id, user.name, user.email ?? `${user.id}@requestflow.local`, user.role, user.departmentId ?? null, user.active !== false],
    );
  }
  const requests = requestStore.list();
  for (const request of requests) {
    await client.query(
      `INSERT INTO requestflow_requests (id, created_by, assigned_manager_id, status, data, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
       ON CONFLICT (id) DO UPDATE SET
         created_by = EXCLUDED.created_by,
         assigned_manager_id = EXCLUDED.assigned_manager_id,
         status = EXCLUDED.status,
         data = EXCLUDED.data,
         updated_at = EXCLUDED.updated_at`,
      [request.id, request.createdBy, request.assignedManagerId, request.status, JSON.stringify(request), request.createdAt, request.updatedAt],
    );
  }
  for (const notification of notificationStore.listAll()) {
    await client.query(
      `INSERT INTO requestflow_notifications (id, user_id, request_id, message, created_at, read_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET read_at = EXCLUDED.read_at`,
      [notification.id, notification.userId, notification.requestId, notification.message, notification.createdAt, notification.readAt ?? null],
    );
  }
  await writeAudit(client, previous, requests);
}

export async function withBusinessTransaction<T>(work: () => T | Promise<T>): Promise<T> {
  if (process.env.NODE_ENV !== "production") return work();
  const pool = getPool();
  let client: PoolClient;
  try {
    client = await pool.connect();
  } catch {
    throw new BusinessDatabaseUnavailableError();
  }
  const memoryRequests = requestStore.list();
  const memoryNotifications = notificationStore.listAll();
  const memoryUsers = userStore.list();
  const memoryDepartments = departmentStore.list();
  let applicationError = false;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(721946230184)");
    const [requestResult, notificationResult, userResult, departmentResult] = await Promise.all([
      client.query("SELECT id, data FROM requestflow_requests ORDER BY created_at"),
      client.query("SELECT id, user_id, request_id, message, created_at, read_at FROM requestflow_notifications"),
      client.query("SELECT id, name, email, role, department_id, active FROM requestflow_users"),
      client.query("SELECT id, name, created_at FROM requestflow_departments"),
    ]);
    const users = userResult.rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      email: String(row.email),
      role: String(row.role) as Role,
      departmentId: row.department_id ? String(row.department_id) : undefined,
      active: Boolean(row.active),
    } satisfies User));
    const departments = departmentResult.rows.map((row) => ({
      id: String(row.id), name: String(row.name), createdAt: new Date(String(row.created_at)).toISOString(),
    } satisfies Department));
    if (users.length) userStore.replaceAll(users);
    if (departments.length) departmentStore.replaceAll(departments);
    const requests = (requestResult.rows as JsonRow<Request>[]).map((row) => jsonData(row.data));
    const notifications = notificationResult.rows.map((row) => ({
      id: String(row.id),
      userId: String(row.user_id),
      requestId: String(row.request_id),
      message: String(row.message),
      createdAt: new Date(String(row.created_at)).toISOString(),
      ...(row.read_at ? { readAt: new Date(String(row.read_at)).toISOString() } : {}),
    } satisfies Notification));
    requestStore.replaceAll(requests);
    notificationStore.replaceAll(notifications);
    let result: T;
    try { result = await work(); }
    catch (error) { applicationError = true; throw error; }
    await persistSnapshot(client, requests);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* The original transaction error is more useful. */ }
    requestStore.replaceAll(memoryRequests);
    notificationStore.replaceAll(memoryNotifications);
    userStore.replaceAll(memoryUsers);
    departmentStore.replaceAll(memoryDepartments);
    if (error instanceof BusinessDatabaseUnavailableError || applicationError) throw error;
    throw new BusinessDatabaseUnavailableError();
  } finally {
    client.release();
  }
}

export async function listAuditLogs(): Promise<Array<{
  id: string; requestId: string; userId: string; userRole: Role | "UNKNOWN";
  action: string; previousStatus: Status | null; newStatus: Status;
  occurredAt: string; comments: string | null;
}>> {
  const pool = getPool();
  try {
    const result = await pool.query(
      `SELECT id, request_id, user_id, user_role, action, previous_status, new_status, occurred_at, comments
       FROM requestflow_audit_logs ORDER BY occurred_at DESC LIMIT 1000`,
    );
    return result.rows.map((row) => ({
      id: String(row.id),
      requestId: String(row.request_id),
      userId: String(row.user_id),
      userRole: String(row.user_role) as Role | "UNKNOWN",
      action: String(row.action),
      previousStatus: row.previous_status ? String(row.previous_status) as Status : null,
      newStatus: String(row.new_status) as Status,
      occurredAt: new Date(String(row.occurred_at)).toISOString(),
      comments: row.comments ? String(row.comments) : null,
    }));
  } catch {
    throw new BusinessDatabaseUnavailableError();
  }
}
