import { adminUsers } from "@/lib/http";
export function GET(request: Request): Promise<Response> { return adminUsers(request); }
export function POST(request: Request): Promise<Response> { return adminUsers(request); }
