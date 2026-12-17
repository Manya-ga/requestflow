import { markNotificationRead } from "@/lib/http";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> { const { id } = await context.params; return markNotificationRead(request, id); }
