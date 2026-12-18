import { getCurrentSession } from "@/lib/http";

export function GET(request: Request): Promise<Response> {
  return getCurrentSession(request);
}
