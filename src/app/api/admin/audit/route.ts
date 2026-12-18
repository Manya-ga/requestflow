import { adminAudit } from "@/lib/http";

export function GET(request: Request): Promise<Response> {
  return adminAudit(request);
}
