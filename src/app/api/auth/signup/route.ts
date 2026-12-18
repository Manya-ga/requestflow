import { signup } from "@/lib/http";

export function POST(request: Request): Promise<Response> {
  return signup(request);
}
