import { readCookie, verifySession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const s = await verifySession(readCookie(req.headers.get("cookie")));
  return Response.json({ session: s }, { headers: { "Cache-Control": "no-store" } });
}

/** Switch persona role within the same signed-in identity (demo convenience; server re-signs). */
export async function PATCH(req: Request) {
  const { signSession, sessionCookie } = await import("@/lib/session");
  const s = await verifySession(readCookie(req.headers.get("cookie")));
  if (!s) return Response.json({ error: "unauthenticated" }, { status: 401 });
  const { role } = (await req.json().catch(() => ({}))) as { role?: string };
  const next = role === "ml_engineer" || role === "auditor" || role === "risk_officer" ? role : s.role;
  const token = await signSession({ sub: s.sub, name: s.name, email: s.email, picture: s.picture, provider: s.provider, role: next });
  return new Response(JSON.stringify({ ok: true, role: next }), { headers: { "Content-Type": "application/json", "Set-Cookie": sessionCookie(token) } });
}
