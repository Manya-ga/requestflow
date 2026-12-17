import { adminRequests } from "@/lib/http";
export function GET(request: Request): Promise<Response> { return adminRequests(request); }
