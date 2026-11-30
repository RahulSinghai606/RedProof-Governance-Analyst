// Verifies a Google Identity Services ID token (credential) and starts a session.
import type { Role } from "@/lib/domain";
import { sessionCookie, signSession } from "@/lib/session";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return Response.json({ error: "google_signin_not_configured" }, { status: 503 });
  const { credential, role } = (await req.json().catch(() => ({}))) as { credential?: string; role?: Role };
  if (!credential) return Response.json({ error: "missing_credential" }, { status: 400 });
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`, { cache: "no-store" });
  if (!r.ok) return Response.json({ error: "invalid_token" }, { status: 401 });
  const t = (await r.json()) as { aud?: string; sub?: string; email?: string; email_verified?: string; name?: string; picture?: string; iss?: string; exp?: string };
  if (t.aud !== clientId || !t.sub || !/accounts\.google\.com$/.test(t.iss ?? "") || Number(t.exp) * 1000 < Date.now()) {
    return Response.json({ error: "invalid_token" }, { status: 401 });
  }
  const safeRole: Role = role === "ml_engineer" || role === "auditor" ? role : "risk_officer";
  const token = await signSession({ sub: `google:${t.sub}`, name: t.name ?? t.email ?? "Google user", email: t.email ?? "", picture: t.picture, role: safeRole, provider: "google" });
  return new Response(JSON.stringify({ ok: true, name: t.name, role: safeRole }), { headers: { "Content-Type": "application/json", "Set-Cookie": sessionCookie(token) } });
}
