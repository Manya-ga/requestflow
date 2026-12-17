import { describe, expect, it } from "vitest";
import { filterRequests } from "../src/lib/request-filter";
import type { Request } from "../src/lib/types";
const rows: Request[] = [
  { id: "REQ-1", title: "New laptop", description: "Developer equipment request.", status: "DRAFT", createdBy: "creator-1", createdAt: "2026-01-01", updatedAt: "2026-01-01", assignedManagerId: "reviewer-1", departmentId: "dept-operations", statusHistory: [], activityHistory: [], assignmentHistory: [], messages: [] },
  { id: "REQ-2", title: "Office chairs", description: "Ergonomic seating.", status: "APPROVED", createdBy: "creator-1", createdAt: "2026-01-02", updatedAt: "2026-01-02", assignedManagerId: "reviewer-1", departmentId: "dept-operations", statusHistory: [], activityHistory: [], assignmentHistory: [], messages: [] },
];
describe("request search and filters", () => {
  it("searches title, description, and request ID case-insensitively", () => {
    expect(filterRequests(rows, "LAPTOP", "ALL")).toHaveLength(1);
    expect(filterRequests(rows, "REQ-2", "ALL")[0].title).toBe("Office chairs");
    expect(filterRequests(rows, "ergonomic", "ALL")).toHaveLength(1);
  });
  it("filters by status and combines status with search", () => {
    expect(filterRequests(rows, "", "APPROVED")).toHaveLength(1);
    expect(filterRequests(rows, "chair", "DRAFT")).toHaveLength(0);
  });
});
