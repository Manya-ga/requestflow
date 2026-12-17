import { listNotifications } from "@/lib/http";
export function GET(request: Request): Promise<Response> { return listNotifications(request); }
