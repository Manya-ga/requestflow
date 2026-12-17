import { getCurrentSession } from "@/lib/http";

export function GET(request: Request): Response {
  return getCurrentSession(request);
}
