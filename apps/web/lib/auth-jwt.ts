const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64url");
  }
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(value, "base64url"));
  }
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function importHmacKey(secret: string, usage: "sign" | "verify") {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage]
  );
}

export type AuthJwtClaims = {
  sub: string;
  email?: string;
  role?: string;
  user_metadata?: Record<string, unknown>;
  iat: number;
  exp: number;
};

export async function signJwt(
  payload: Omit<AuthJwtClaims, "iat" | "exp">,
  secret: string,
  ttlSeconds = 60 * 60 * 24 * 7
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const claims: AuthJwtClaims = {
    ...payload,
    iat: now,
    exp: now + ttlSeconds,
  };
  const headerPart = toBase64Url(encoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payloadPart = toBase64Url(encoder.encode(JSON.stringify(claims)));
  const signingInput = `${headerPart}.${payloadPart}`;
  const key = await importHmacKey(secret, "sign");
  const sigBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(signingInput));
  const sigPart = toBase64Url(new Uint8Array(sigBuffer));
  return `${signingInput}.${sigPart}`;
}

export async function verifyJwt(
  token: string,
  secret: string,
  options: { allowExpired?: boolean } = {}
): Promise<AuthJwtClaims | null> {
  if (!token || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, sigPart] = parts;
  if (!headerPart || !payloadPart || !sigPart) return null;

  try {
    const header = JSON.parse(decoder.decode(fromBase64Url(headerPart))) as { alg?: string };
    if (header.alg !== "HS256") return null;

    const key = await importHmacKey(secret, "verify");
    const sigBytes = fromBase64Url(sigPart);
    const sigCopy = new Uint8Array(sigBytes.byteLength);
    sigCopy.set(sigBytes);
    const ok = await crypto.subtle.verify(
      "HMAC",
      key,
      sigCopy,
      encoder.encode(`${headerPart}.${payloadPart}`)
    );
    if (!ok) return null;

    const claims = JSON.parse(decoder.decode(fromBase64Url(payloadPart))) as AuthJwtClaims;
    if (!claims?.sub || typeof claims.exp !== "number") return null;

    const now = Math.floor(Date.now() / 1000);
    if (!options.allowExpired && claims.exp <= now) return null;
    if (options.allowExpired && claims.exp + 60 * 60 * 24 * 7 <= now) return null;

    return claims;
  } catch {
    return null;
  }
}
