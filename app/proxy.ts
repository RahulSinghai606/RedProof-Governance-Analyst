// Console pages require a signed session; the landing page, /login and the API stay public
// (API writes are still role-checked; the Gemini Enterprise agent calls the API directly).
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

export async function proxy(req: NextRequest) {
  const s = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (s) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/overview/:path*", "/command/:path*", "/live/:path*", "/redteam/:path*", "/approvals/:path*", "/audit/:path*", "/users/:path*", "/performance/:path*", "/policies/:path*"],
};
