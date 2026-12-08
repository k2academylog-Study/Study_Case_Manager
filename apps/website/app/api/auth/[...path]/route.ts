import { getAuth } from "@/lib/neon-auth/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ path: string[] }> };
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

function lazyHandler(method: Method) {
  return async (request: Request, context: RouteContext) => {
    return getAuth().handler()[method](request, context);
  };
}

export const GET = lazyHandler("GET");
export const POST = lazyHandler("POST");
export const PUT = lazyHandler("PUT");
export const PATCH = lazyHandler("PATCH");
export const DELETE = lazyHandler("DELETE");
