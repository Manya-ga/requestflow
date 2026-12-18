import { z } from "zod";
export const createRequestSchema = z.object({ title: z.string().trim().min(3, "Title must be at least 3 characters").max(120), description: z.string().trim().min(10, "Description must be at least 10 characters").max(4000), assignedManagerId: z.string().trim().min(1).max(100), departmentId: z.string().trim().min(1).max(100), category: z.string().trim().min(2).max(80).default("General"), priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL") }).strict();
export const loginSchema = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(128) }).strict();
export const signupSchema = z.object({ name: z.string().trim().min(2).max(100), email: z.string().trim().email().max(254), password: z.string().min(10).max(128) }).strict();
export const demoLoginSchema = z.object({ role: z.enum(["CREATOR", "REVIEWER", "ADMIN"]) }).strict();
export const updateDraftSchema = createRequestSchema;
export const rejectSchema = z.object({ reason: z.string().trim().min(3, "A rejection reason of at least 3 characters is required").max(1000) }).strict();
export const messageSchema = z.object({ content: z.string().trim().min(1, "Message cannot be empty").max(4000) }).strict();
export const assignmentSchema = z.object({ assignedManagerId: z.string().trim().min(1).max(100), departmentId: z.string().trim().min(1).max(100) }).strict();
export const createUserSchema = z.object({ name: z.string().trim().min(2).max(100), email: z.string().trim().email().max(254), role: z.enum(["CREATOR", "REVIEWER", "DEPARTMENT_HANDLER", "ADMIN"]), departmentId: z.string().trim().min(1).max(100).optional() }).strict();
export const updateUserSchema = z.object({ name: z.string().trim().min(2).max(100).optional(), email: z.string().trim().email().max(254).optional(), role: z.enum(["CREATOR", "REVIEWER", "DEPARTMENT_HANDLER", "ADMIN"]).optional(), departmentId: z.string().trim().min(1).max(100).nullable().optional(), active: z.boolean().optional() }).strict().refine((value) => Object.keys(value).length > 0);
export const departmentSchema = z.object({ name: z.string().trim().min(2).max(80) }).strict();
export const emptyActionSchema = z.object({}).strict();
export const notificationReadSchema = z.object({}).strict();
export type CreateRequestInput = z.input<typeof createRequestSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RejectInput = z.infer<typeof rejectSchema>;

export const routeToHandlerSchema = z.object({ handlerId: z.string().trim().min(1).max(100), expectedCompletionDate: z.string().date().optional() }).strict();
export const fulfillmentActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("accept") }).strict(),
  z.object({ action: z.literal("progress"), note: z.string().trim().min(3).max(2000), expectedCompletionDate: z.string().date().optional() }).strict(),
  z.object({ action: z.literal("on_hold"), reason: z.string().trim().min(3).max(1000) }).strict(),
  z.object({ action: z.literal("resume") }).strict(),
  z.object({ action: z.literal("fulfill"), details: z.string().trim().min(3).max(2000) }).strict(),
]);
export const receiptConfirmationSchema = z.object({}).strict();
