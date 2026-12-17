import { assignHandler } from "@/lib/http";
export function PATCH(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> { return context.params.then(({ id }) => assignHandler(request, id)); }
