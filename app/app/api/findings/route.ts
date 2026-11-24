// GET /api/findings?severity=&status= — red-team findings.  PATCH /api/findings { id, status } — triage.
import { actorOf, body, guardRole, json } from "@/lib/api";
import type { Finding } from "@/lib/domain";
import { store } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  let findings = await store.findings.list();
  const sev = p.get("severity");
  const status = p.get("status");
  if (sev) findings = findings.filter((f) => f.severity === sev);
  if (status) findings = findings.filter((f) => f.status === status);
  return json({ findings });
}

export async function PATCH(req: Request) {
  const denied = guardRole(req, "ticket");
  if (denied) return denied;
  const b = await body<{ id: string; status: Finding["status"] }>(req);
  if (!b.id || !b.status) return json({ error: "id and status required" }, { status: 400 });
  const f = await store.findings.update(b.id, { status: b.status }, actorOf(req));
  return f ? json({ finding: f }) : json({ error: "not_found" }, { status: 404 });
}
