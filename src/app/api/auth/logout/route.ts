import { logout } from "@/lib/http";

export function POST(request: Request): Promise<Response> {
  return logout(request);
}
