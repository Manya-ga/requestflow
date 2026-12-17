import { logout } from "@/lib/http";

export function POST(request: Request): Response {
  return logout(request);
}
