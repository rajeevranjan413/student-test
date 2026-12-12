import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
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

export type AccountStatus = "pending" | "approved";

/** Whether a user may hold a session; pending is checked before deactivated. */
export function accountState(
  u: Pick<UserDoc, "active" | "status">
): "ok" | "pending" | "deactivated" {
  if (u.status === "pending") return "pending";
  if (u.active === false) return "deactivated";
  return "ok";
}

/** A stored user (the merged auth.users + profiles of the SQL era). */
export type UserDoc = Doc & {
  email: string;
  phone?: string | null;
  password_hash: string;
  role: Role;
  full_name: string | null;
  active: boolean;
  /** `pending` until the admin approves a self-registration (D39); missing = approved. */
  status?: AccountStatus;
  avatar?: string | null;
  email_verified_at?: string | null;
  approved_at?: string | null;
  /** Last password change; sessions issued before it are rejected (D41). */
  password_changed_at?: string | null;
  created_at: string;
};

/** Resolve the authenticated, approved + active user from the session cookie, or null. */
export async function getAuthedUser(): Promise<AuthedUser | null> {
  const cookieStore = await cookies();
  const claims = await verifySessionToken(cookieStore.get(SESSION_COOKIE)?.value);
  if (!claims) return null;

  const users = await col<UserDoc>("users");
  const user = await users.findOne(
    { _id: claims.sub },
    { projection: { email: 1, role: 1, active: 1, status: 1, password_changed_at: 1 } }
  );
  if (!user || accountState(user) !== "ok" || sessionRevoked(claims.iat, user.password_changed_at)) {
    // Deleted / deactivated / not yet approved: drop the cookie so the proxy stops
    // treating the browser as signed in (otherwise /login would bounce back).
    try {
      cookieStore.delete(SESSION_COOKIE);
    } catch {
      // Not writable outside a Route Handler — harmless.
    }
    return null;
  }

  return { id: user._id, email: user.email ?? null, role: user.role ?? "student" };
}

/**
 * A session is revoked when it was issued before the user's last password change
 * (compared in whole seconds — the JWT `iat` granularity), so changing a password
 * signs out every other device (D41). A token without `iat` predates this check.
 */
export function sessionRevoked(
  iat: number | null,
  passwordChangedAt: string | null | undefined
): boolean {
  if (!passwordChangedAt) return false;
  const changed = Math.floor(Date.parse(passwordChangedAt) / 1000);
  return iat == null || iat < changed;
}

/** Check a plain password against the caller's stored bcrypt hash. */
export async function verifyPassword(userId: string, password: unknown): Promise<boolean> {
  if (typeof password !== "string" || !password) return false;
  const user = await (await col<UserDoc>("users")).findOne(
    { _id: userId },
    { projection: { password_hash: 1 } }
  );
  return Boolean(user?.password_hash) && (await bcrypt.compare(password, user!.password_hash));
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
