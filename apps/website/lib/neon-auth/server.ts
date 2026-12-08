import "server-only";
import { createNeonAuth } from "@neon/auth/next/server";

type NeonAuthInstance = ReturnType<typeof createNeonAuth>;
let cachedAuth: NeonAuthInstance | undefined;

export function getAuth(): NeonAuthInstance {
  if (!cachedAuth) {
    const baseUrl = process.env.NEON_AUTH_BASE_URL;
    const secret = process.env.NEON_AUTH_COOKIE_SECRET;
    if (!baseUrl || !secret) {
      throw new Error(
        "Neon Auth environment variables (NEON_AUTH_BASE_URL, NEON_AUTH_COOKIE_SECRET) are not configured."
      );
    }
    cachedAuth = createNeonAuth({
      baseUrl,
      cookies: { secret, sessionDataTtl: 1 },
    });
  }
  return cachedAuth;
}

export const auth: NeonAuthInstance = new Proxy({} as NeonAuthInstance, {
  get(_target, prop, receiver) {
    const instance = getAuth();
    const value = Reflect.get(instance, prop, receiver);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
