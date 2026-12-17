import { requireAdmin } from "./authorization";
import { departmentStore, userStore } from "./user-store";
import { requestStore } from "./store";
import { RequestServiceError } from "./request-service-error";
import type { Department, Role, User } from "./types";
export const adminService = {
  listUsers(admin: User) { requireAdmin(admin); return userStore.list(); },
  createUser(admin: User, input: { name: string; email: string; role: Role; departmentId?: string }) {
    requireAdmin(admin);
    if (userStore.list().some((user) => user.email?.toLowerCase() === input.email.toLowerCase())) throw new RequestServiceError("A user with this email already exists.", 400);
    if (input.departmentId && !departmentStore.get(input.departmentId)) throw new RequestServiceError("Department not found.", 400);
    if ((input.role === "REVIEWER" || input.role === "DEPARTMENT_HANDLER") && !input.departmentId) throw new RequestServiceError("Managers and Department Handlers must be assigned to a department.", 400);
    return userStore.add({ ...input, active: true });
  },
  updateUser(admin: User, id: string, input: { name?: string; email?: string; role?: Role; departmentId?: string | null; active?: boolean }) {
    requireAdmin(admin);
    const current = userStore.get(id);
    if (!current) throw new RequestServiceError("User not found.", 404);
    if (input.email && userStore.list().some((user) => user.id !== id && user.email?.toLowerCase() === input.email!.toLowerCase())) throw new RequestServiceError("A user with this email already exists.", 400);
    const departmentId = input.departmentId === null ? undefined : input.departmentId ?? current.departmentId;
    if (departmentId && !departmentStore.get(departmentId)) throw new RequestServiceError("Department not found.", 400);
    const role = input.role ?? current.role;
    if ((role === "REVIEWER" || role === "DEPARTMENT_HANDLER") && !departmentId) throw new RequestServiceError("Managers and Department Handlers must be assigned to a department.", 400);
    const updated = userStore.update(id, { ...input, departmentId });
    if (!updated) throw new RequestServiceError("User not found.", 404);
    return updated;
  },
  listDepartments(admin: User) { requireAdmin(admin); return departmentStore.list(); },
  createDepartment(admin: User, name: string) { requireAdmin(admin); if (departmentStore.list().some((department) => department.name.toLowerCase() === name.toLowerCase())) throw new RequestServiceError("A department with this name already exists.", 400); return departmentStore.add(name); },
  updateDepartment(admin: User, id: string, name: string): Department {
    requireAdmin(admin);
    if (!departmentStore.get(id)) throw new RequestServiceError("Department not found.", 404);
    if (departmentStore.list().some((department) => department.id !== id && department.name.toLowerCase() === name.toLowerCase())) throw new RequestServiceError("A department with this name already exists.", 400);
    const updated = departmentStore.update(id, name);
    if (!updated) throw new RequestServiceError("Department not found.", 404);
    return updated;
  },
  listAllRequests(admin: User) { requireAdmin(admin); return requestStore.list(); },
};
