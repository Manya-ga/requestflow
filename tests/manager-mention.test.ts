import { describe, expect, it } from "vitest";
import { formatManagerMention, resolveManagerMention } from "../src/lib/manager-mention";

const managers = [
  { id: "reviewer-1", name: "Demo Manager", email: "manager@requestflow.demo", departmentId: "dept-operations", department: "Operations" },
  { id: "reviewer-2", name: "Finance Manager", email: "finance.manager@requestflow.demo", departmentId: "dept-finance", department: "Finance" },
];

describe("registered @Manager picker values", () => {
  it("shows the mention, manager email and department", () => {
    expect(formatManagerMention(managers[1])).toBe("@Finance Manager · finance.manager@requestflow.demo — Finance");
  });
  it("resolves only an exact registered manager option to its server user ID", () => {
    const option = formatManagerMention(managers[0]);
    expect(resolveManagerMention(option, managers)?.id).toBe("reviewer-1");
    expect(resolveManagerMention("@unregistered.manager@example.com", managers)).toBeUndefined();
  });
});
