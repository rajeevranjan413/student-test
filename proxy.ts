import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/utils/session";

/**
 * Route gating by role (D38). Reads the signed session cookie only — no DB call —
 * so it stays cheap on every navigation. This is UX routing, not the security
 * boundary: every API route re-checks the user (role + active) via utils/auth.ts.
 */
export async function proxy(request: NextRequest) {
  const session = await verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  const path = request.nextUrl.pathname;

  const isAdminRoute = path.startsWith("/admin");
  const isStudentRoute = path.startsWith("/student");
  const isAuthRoute = path.startsWith("/login") || path.startsWith("/signup");
  // The `/` landing page is meant for signed-out visitors.
  const isRootRoute = path === "/";

  // 1. Unauthenticated users can't reach protected areas.
  if (!session && (isAdminRoute || isStudentRoute)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  if (session) {
    const home = session.role === "teacher" ? "/admin" : "/student";

    // 2. Students can't open admin pages.
    if (isAdminRoute && session.role !== "teacher") {
      return NextResponse.redirect(new URL("/student", request.url));
    }

    // 3. Signed-in users skip the sign-in / landing screens.
    if (isAuthRoute || isRootRoute) {
      return NextResponse.redirect(new URL(home, request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - api routes
     */
    "/((?!_next/static|_next/image|favicon.ico|api|.*\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
