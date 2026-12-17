import { describe, expect, it } from "vitest";
import { getRequestStats } from "../src/lib/dashboard-stats";

 describe("dashboard statistics", () => {
  it("counts each status from accessible API records", () => {
    const stats = getRequestStats([
      { status: "DRAFT" },
      { status: "SUBMITTED" },
      { status: "APPROVED" },
      { status: "REJECTED" },
      { status: "CANCELLED" },
    ]);
    expect(stats).toEqual({ total: 5, draft: 1, submitted: 1, approved: 1, rejected: 1, cancelled: 1, processing: 0, onHold: 0, fulfilled: 0 });
  });
});
