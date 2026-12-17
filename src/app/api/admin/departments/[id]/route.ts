import { adminDepartment } from "@/lib/http";
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> { const { id } = await context.params; return adminDepartment(request, id); }
