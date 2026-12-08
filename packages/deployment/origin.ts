/** Deployment origins are configuration, never business constants. */
export function configuredOrigin(value: string | undefined, setting: string): string | undefined {
  if (!value?.trim()) return undefined;
  let url: URL;
  try { url = new URL(value.trim()); }
  catch { throw new Error(`${setting} must be an absolute HTTPS origin.`); }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
      (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))) {
    throw new Error(`${setting} must be an HTTPS origin without credentials, a path, query or fragment. HTTP is allowed only on loopback for local development.`);
  }
  return url.origin;
}

export function requiredOrigin(value: string | undefined, setting: string): string {
  const origin = configuredOrigin(value, setting);
  if (!origin) throw new Error(`Set ${setting} to the public origin for this deployment.`);
  return origin;
}

export function sameConfiguredOrigin(request: Pick<Request, "headers">, value: string | undefined, setting: string): boolean {
  return request.headers.get("origin") === requiredOrigin(value, setting);
}
