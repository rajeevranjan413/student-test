import { cookies } from "next/headers";
import { col, type Doc } from "./db";
import { SESSION_COOKIE, verifySessionToken } from "./session";

/**
 * Server-side auth helpers shared by every Route Handler.
 *
 * Roles in this codebase: ('student' | 'teacher') and `teacher` is the spec's
 * "admin". Use `requireTeacher` to gate admin-only endpoints and `requireUser` for
 * any authenticated endpoint. The session cookie only identifies the user; role and
 * the `active` flag are re-read from the DB on every call (D38).
 */

export type Role = "student" | "teacher";

export type AuthedUser = {
  id: string;
  email: string | null;
  role: Role;
};

/** A stored user (the merged auth.users + profiles of the SQL era). */
export type UserDoc = Doc & {
  email: string;
  phone?: string | null;
  password_hash: string;
  role: Role;
  full_name: string | null;
  active: boolean;
  created_at: string;
};

/** Resolve the authenticated, active user from the session cookie, or null. */
export async function getAuthedUser(): Promise<AuthedUser | null> {
  const cookieStore = await cookies();
  const claims = await verifySessionToken(cookieStore.get(SESSION_COOKIE)?.value);
  if (!claims) return null;

  const users = await col<UserDoc>("users");
  const user = await users.findOne(
    { _id: claims.sub },
    { projection: { email: 1, role: 1, active: 1 } }
  );
  if (!user || user.active === false) {
    // Deleted / deactivated: drop the cookie so the proxy stops treating the
    // browser as signed in (otherwise /login would bounce back to the dashboard).
    try {
      cookieStore.delete(SESSION_COOKIE);
    } catch {
      // Not writable outside a Route Handler — harmless.
    }
    return null;
  }

  return { id: user._id, email: user.email ?? null, role: user.role ?? "student" };
}

/** Thrown by the require* guards; carries the HTTP status to return. */
export class AuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Require any authenticated user. */
export async function requireUser(): Promise<{ user: AuthedUser }> {
  const user = await getAuthedUser();
  if (!user) throw new AuthError("Unauthorized", 401);
  return { user };
}

/** Require an authenticated teacher (admin). */
export async function requireTeacher(): Promise<{ user: AuthedUser }> {
  const { user } = await requireUser();
  if (user.role !== "teacher") throw new AuthError("Forbidden", 403);
  return { user };
}

/** Require an authenticated student. */
export async function requireStudent(): Promise<{ user: AuthedUser }> {
  const { user } = await requireUser();
  if (user.role !== "student") throw new AuthError("Forbidden", 403);
  return { user };
}
