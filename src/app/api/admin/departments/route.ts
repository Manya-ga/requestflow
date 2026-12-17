import { adminDepartments } from "@/lib/http";
export function GET(request: Request): Promise<Response> { return adminDepartments(request); }
export function POST(request: Request): Promise<Response> { return adminDepartments(request); }
