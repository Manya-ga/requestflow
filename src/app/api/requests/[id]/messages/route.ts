import { getMessages, postMessage } from "@/lib/http";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> { const { id } = await context.params; return getMessages(request, id); }
export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> { const { id } = await context.params; return postMessage(request, id); }
