import { randomUUID } from "node:crypto";
import type { Department, Role, User } from "./types";

const seededDepartments: Department[] = [
  { id: "dept-operations", name: "Operations", createdAt: "2026-01-01T00:00:00.000Z" },
  { id: "dept-finance", name: "Finance", createdAt: "2026-01-01T00:00:00.000Z" },
  { id: "dept-technology", name: "Technology", createdAt: "2026-01-01T00:00:00.000Z" },
];
const seededUsers: User[] = [
  { id: "creator-1", role: "CREATOR", name: "Demo Creator", email: "creator@requestflow.demo", departmentId: "dept-operations", active: true },
  { id: "creator-2", role: "CREATOR", name: "Design Creator", email: "design.creator@requestflow.demo", departmentId: "dept-technology", active: true },
  { id: "reviewer-1", role: "REVIEWER", name: "Demo Manager", email: "manager@requestflow.demo", departmentId: "dept-operations", active: true },
  { id: "reviewer-2", role: "REVIEWER", name: "Finance Manager", email: "finance.manager@requestflow.demo", departmentId: "dept-finance", active: true },
  { id: "reviewer-3", role: "REVIEWER", name: "Technology Manager", email: "technology.manager@requestflow.demo", departmentId: "dept-technology", active: true },
  { id: "handler-1", role: "DEPARTMENT_HANDLER", name: "Operations Handler", email: "handler.operations@requestflow.demo", departmentId: "dept-operations", active: true },
  { id: "handler-4", role: "DEPARTMENT_HANDLER", name: "Operations Handler Backup", email: "handler.operations.backup@requestflow.demo", departmentId: "dept-operations", active: true },
  { id: "handler-2", role: "DEPARTMENT_HANDLER", name: "Finance Handler", email: "handler.finance@requestflow.demo", departmentId: "dept-finance", active: true },
  { id: "handler-3", role: "DEPARTMENT_HANDLER", name: "Technology Handler", email: "handler.technology@requestflow.demo", departmentId: "dept-technology", active: true },
  { id: "admin-1", role: "ADMIN", name: "Demo Administrator", email: "admin@requestflow.demo", active: true },
];
const g = globalThis as typeof globalThis & { __requestFlowUsers?: Map<string, User>; __requestFlowDepartments?: Map<string, Department> };
const users = g.__requestFlowUsers ?? (g.__requestFlowUsers = new Map(seededUsers.map((u) => [u.id, u])));
const departments = g.__requestFlowDepartments ?? (g.__requestFlowDepartments = new Map(seededDepartments.map((d) => [d.id, d])));
export const userStore = {
  get(id: string) { return users.get(id); },
  list() { return [...users.values()].map((user) => ({ ...user })); },
  replaceAll(items: User[]) { users.clear(); for (const user of items) users.set(user.id, { ...user }); },
  add(input: Omit<User, "id">) { const user = { ...input, id: `user-${randomUUID()}` }; users.set(user.id, user); return user; },
  addWithId(id: string, input: Omit<User, "id">) { const user = { ...input, id }; users.set(id, user); return user; },
  update(id: string, changes: Partial<Pick<User, "name" | "email" | "role" | "departmentId" | "active">>) { const current = users.get(id); if (!current) return undefined; const user = { ...current, ...changes }; users.set(id, user); return user; },
  clear() { users.clear(); for (const user of seededUsers) users.set(user.id, user); },
};
export const departmentStore = {
  get(id: string) { return departments.get(id); },
  list() { return [...departments.values()].map((department) => ({ ...department })); },
  replaceAll(items: Department[]) { departments.clear(); for (const department of items) departments.set(department.id, { ...department }); },
  add(name: string) { const department = { id: `dept-${randomUUID()}`, name, createdAt: new Date().toISOString() }; departments.set(department.id, department); return department; },
  update(id: string, name: string) { const current = departments.get(id); if (!current) return undefined; const department = { ...current, name }; departments.set(id, department); return department; },
  clear() { departments.clear(); for (const department of seededDepartments) departments.set(department.id, department); },
};
export const roles: readonly Role[] = ["CREATOR", "REVIEWER", "DEPARTMENT_HANDLER", "ADMIN"];
