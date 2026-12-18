import { adminWorkflowAction } from "@/lib/http";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: RouteContext): Promise<Response> {
  const { id } = await params;
  return adminWorkflowAction(request, id, "RETURNED_FOR_CLARIFICATION");
}
