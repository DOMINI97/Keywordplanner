import { NextResponse } from "next/server";

// Optional access control for mutating API routes. KeywordLab is designed for
// local single-user use; if you expose it beyond localhost, set
// APP_ACCESS_TOKEN and every state-changing API request must send it in the
// "x-app-token" header. Reads stay open; no token configured means no gate.
const OPEN_PATHS = ["/api/health", "/api/dev/rate-limit-reset"];

export function middleware(request) {
  if (request.method === "GET" || request.method === "HEAD") {
    return NextResponse.next();
  }
  if (OPEN_PATHS.some((path) => request.nextUrl.pathname.startsWith(path))) {
    return NextResponse.next();
  }
  const expected = process.env.APP_ACCESS_TOKEN;
  if (!expected) {
    return NextResponse.next();
  }
  const provided = request.headers.get("x-app-token");
  if (provided === expected) {
    return NextResponse.next();
  }
  return NextResponse.json({ error: "Unauthorized. Send the access token in the x-app-token header." }, { status: 401 });
}

export const config = {
  matcher: "/api/:path*",
};
