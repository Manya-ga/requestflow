import { demoLogin } from "@/lib/http";

export function POST(request: Request): Promise<Response> {
  return demoLogin(request);
}
