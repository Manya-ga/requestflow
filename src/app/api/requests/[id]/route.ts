import { getRequest, updateRequest } from "@/lib/http";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: RouteContext): Promise<Response> {
  const { id } = await params;
  return getRequest(request, id);
}

export async function PATCH(request: Request, { params }: RouteContext): Promise<Response> {
  const { id } = await params;
  return updateRequest(request, id);
}
