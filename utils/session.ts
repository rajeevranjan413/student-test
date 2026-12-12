// Session tokens (DECISIONS D38): an HS256 JWT in an httpOnly cookie, signed with
// AUTH_SECRET. Uses `jose` only, so it also runs in the proxy (middleware). The
// token carries the role for cheap routing; API guards still re-load the user from
// the DB on every request (role + active flag), so the token is never the authority.

import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "ncc_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

export type SessionClaims = { sub: string; role: "student" | "teacher" };
/** Verified claims, plus when the token was issued (seconds) — used to revoke sessions
 *  older than a password change (D41). */
export type VerifiedClaims = SessionClaims & { iat: number | null };

function secretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("AUTH_SECRET must be set to at least 32 characters.");
  return new TextEncoder().encode(secret);
}

export async function createSessionToken(claims: SessionClaims): Promise<string> {
  return new SignJWT({ role: claims.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE_SECONDS}s`)
    .sign(secretKey());
}

/** Verify a token; null when missing, expired, or tampered with. */
export async function verifySessionToken(
  token: string | undefined
): Promise<VerifiedClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    const role = payload.role === "teacher" ? "teacher" : "student";
    return payload.sub
      ? { sub: payload.sub, role, iat: typeof payload.iat === "number" ? payload.iat : null }
      : null;
  } catch {
    return null;
  }
}

/** Cookie attributes for the session cookie. */
export function sessionCookieOptions(maxAge = MAX_AGE_SECONDS) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}
