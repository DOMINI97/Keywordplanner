import { NextResponse } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "./lib/authToken";

// Every page and API route requires a signed-in account, except the public
// entry points listed here. The cookie is verified cryptographically here (no
// database call in the Edge runtime); routes additionally load the user.
const PUBLIC_PATHS = [
  "/",
  "/login",
  "/explorer",
  "/api/auth/login",
  "/api/auth/register",
  "/api/auth/logout",
  "/api/auth/me",
  "/api/health",
  "/api/keywords",
  "/api/metrics",
  "/api/competition",
  "/api/dev/rate-limit-reset",
];

function isPublic(pathname) {
  if (PUBLIC_PATHS.includes(pathname)) return true;
  // API routes match exactly: a public entry point must not expose its
  // sub-routes (e.g. /api/metrics must not make /api/metrics/status public).
  if (pathname.startsWith("/api/")) return false;
  // Page sections may have sub-paths (e.g. /explorer/...). "/" stays exact.
  return PUBLIC_PATHS.some((path) => path !== "/" && pathname.startsWith(`${path}/`));
}

export async function middleware(request) {
  const { pathname } = request.nextUrl;
  if (isPublic(pathname)) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const session = token ? await verifySessionToken(token) : null;
  if (session) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  }

  const loginUrl = request.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.search = "";
  if (pathname !== "/") loginUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
