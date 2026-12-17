export interface ManagerOption {
  id: string;
  name: string;
  email: string;
  departmentId: string;
  department: string;
}

/** Display format used by the searchable @Manager datalist. */
export function formatManagerMention(manager: ManagerOption): string {
  return `@${manager.name} · ${manager.email} — ${manager.department}`;
}

/** Resolve the selected display option back to a registered manager ID. */
export function resolveManagerMention(value: string, managers: readonly ManagerOption[]): ManagerOption | undefined {
  return managers.find((manager) => formatManagerMention(manager) === value);
}
