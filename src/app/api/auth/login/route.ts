import { login } from "@/lib/http";

export function POST(request: Request): Promise<Response> {
  return login(request);
}
