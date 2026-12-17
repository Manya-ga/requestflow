import { getDirectory } from "@/lib/http";
export function GET(request: Request): Promise<Response> { return getDirectory(request); }
