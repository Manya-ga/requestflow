import { createRequest, listRequests } from "@/lib/http";

export function GET(request: Request): Promise<Response> {
  return listRequests(request);
}

export function POST(request: Request): Promise<Response> {
  return createRequest(request);
}
