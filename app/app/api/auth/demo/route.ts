import { PERSONAS, sessionCookie, signSession } from "@/lib/session";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const { persona } = (await req.json().catch(() => ({}))) as { persona?: string };
  const p = PERSONAS.find((x) => x.id === persona) ?? PERSONAS[0];
  const token = await signSession({ sub: `demo:${p.id}`, name: p.name, email: p.email, role: p.role, provider: "demo" });
  return new Response(JSON.stringify({ ok: true, name: p.name, role: p.role }), { headers: { "Content-Type": "application/json", "Set-Cookie": sessionCookie(token) } });
}
