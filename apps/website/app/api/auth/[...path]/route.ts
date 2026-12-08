import { auth } from "@/lib/neon-auth/server";
export const runtime = "nodejs";
export const { GET, POST, PUT, PATCH, DELETE } = auth.handler();
