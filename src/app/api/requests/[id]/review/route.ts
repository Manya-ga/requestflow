import { transitionRequest } from "@/lib/http";
export function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> { return context.params.then(({ id }) => transitionRequest(request, id, "MANAGER_REVIEW")); }
