import { beforeEach, describe, expect, it } from "vitest";
import { createRequestSchema, rejectSchema } from "../src/lib/schemas";
import { requestService } from "../src/lib/request-service";
import { RequestServiceError } from "../src/lib/request-service-error";
import { requestStore } from "../src/lib/store";
import { validateStatusTransition } from "../src/lib/workflow";
import type { User } from "../src/lib/types";

const creator: User = { id: "creator-1", role: "CREATOR", name: "Demo Creator" };
const reviewer: User = { id: "reviewer-1", role: "REVIEWER", name: "Demo Reviewer" };
const input = { title: "Equipment request", description: "Please provide equipment for the new team.", assignedManagerId: "reviewer-1", departmentId: "dept-operations" };

beforeEach(() => requestStore.clear());

describe("request validation", () => {
  it("accepts valid create and rejection payloads", () => {
    expect(createRequestSchema.safeParse(input).success).toBe(true);
    expect(rejectSchema.safeParse({ reason: "Needs more detail" }).success).toBe(true);
  });
  it("rejects short, extra, and invalid fields", () => {
    expect(createRequestSchema.safeParse({ title: "x", description: "short" }).success).toBe(false);
    expect(createRequestSchema.safeParse({ ...input, role: "REVIEWER" }).success).toBe(false);
    expect(rejectSchema.safeParse({ reason: "x" }).success).toBe(false);
    expect(rejectSchema.safeParse({ status: "APPROVED" }).success).toBe(false);
  });
});

describe("centralized workflow transitions", () => {
  it("allows only the documented transitions", () => {
    expect(validateStatusTransition("DRAFT", "SUBMITTED", "CREATOR")).toBeNull();
    expect(validateStatusTransition("SUBMITTED", "APPROVED", "REVIEWER")).toBeNull();
    expect(validateStatusTransition("SUBMITTED", "REJECTED", "REVIEWER")).toBeNull();
    expect(validateStatusTransition("REJECTED", "CANCELLED", "CREATOR")).toBeNull();
  });
  it("rejects invalid and terminal transitions", () => {
    expect(validateStatusTransition("DRAFT", "APPROVED", "REVIEWER")).toMatch(/submitted/i);
    expect(validateStatusTransition("APPROVED", "CANCELLED", "CREATOR")).toMatch(/cannot be cancelled/i);
    expect(validateStatusTransition("CANCELLED", "SUBMITTED", "CREATOR")).toMatch(/terminal/i);
  });
});

describe("request service permissions", () => {
  it("creates draft requests for creators and blocks reviewers", () => {
    expect(requestService.create(creator, input).status).toBe("DRAFT");
    expect(() => requestService.create(reviewer, input)).toThrow(RequestServiceError);
  });
  it("enforces creator ownership for view and transition operations", () => {
    const row = requestService.create(creator, input);
    const other: User = { id: "another-creator", role: "CREATOR", name: "Other" };
    expect(() => requestService.getAccessible(other, row.id)).toThrow(/only view/i);
    expect(() => requestService.transition(other, row.id, "SUBMITTED")).toThrow(/only manage/i);
  });
  it("allows only the owning Creator to edit Draft requests", () => {
    const row = requestService.create(creator, input);
    const otherCreator: User = { id: "creator-2", role: "CREATOR", name: "Another Creator" };
    expect(() => requestService.updateDraft(otherCreator, row.id, input)).toThrow(/only manage/i);
    expect(requestService.updateDraft(creator, row.id, { ...input, title: "Updated request" }).title).toBe("Updated request");
    requestService.transition(creator, row.id, "SUBMITTED");
    expect(() => requestService.updateDraft(creator, row.id, input)).toThrow(/only draft/i);
  });

  it("allows reviewers to decide submitted requests but blocks other actions", () => {
    const row = requestService.create(creator, input);
    requestService.transition(creator, row.id, "SUBMITTED");
    expect(() => requestService.transition(creator, row.id, "APPROVED")).toThrow(/only reviewers/i);
    expect(() => requestService.transition(reviewer, row.id, "CANCELLED")).toThrow(/only creators/i);
    expect(requestService.transition(reviewer, row.id, "APPROVED").status).toBe("APPROVED");
  });
  it("stores rejection reasons and enforces cancellation rules", () => {
    const row = requestService.create(creator, input);
    requestService.transition(creator, row.id, "SUBMITTED");
    const rejected = requestService.transition(reviewer, row.id, "REJECTED", "Please add a budget estimate.");
    expect(rejected.rejectionReason).toBe("Please add a budget estimate.");
    expect(requestService.transition(creator, row.id, "CANCELLED").status).toBe("CANCELLED");
    expect(() => requestService.transition(creator, row.id, "SUBMITTED")).toThrow(/terminal/i);
  });
  it("uses compare-and-set so stale concurrent writes cannot overwrite a completed transition", () => {
    const row = requestService.create(creator, input);
    requestService.transition(creator, row.id, "SUBMITTED");
    requestService.transition(reviewer, row.id, "APPROVED");
    const staleWrite = { ...row, status: "REJECTED" as const };
    expect(requestStore.updateIfStatus(row.id, "SUBMITTED", staleWrite)).toBe(false);
    expect(requestStore.get(row.id)?.status).toBe("APPROVED");
  });
});
