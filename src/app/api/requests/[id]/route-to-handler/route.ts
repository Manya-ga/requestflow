import { routeRequestToHandler } from "@/lib/http";
export function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> { return context.params.then(({ id }) => routeRequestToHandler(request, id)); }
