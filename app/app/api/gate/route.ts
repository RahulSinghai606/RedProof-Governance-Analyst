// GET /api/gate — release gate + live criteria.  POST /api/gate { status: "PASS"|"FAIL"|"HOLD", reason } (Risk Officer).
import { actorOf, body, guardRole, json } from "@/lib/api";
import type { GateState } from "@/lib/domain";
import { store } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return json({ gate: await store.gate.get() });
}

export async function POST(req: Request) {
  const denied = guardRole(req, "gate");
  if (denied) return denied;
  const b = await body<{ status: GateState["status"]; reason: string; by: string }>(req);
  if (!b.status || !["PASS", "FAIL", "HOLD"].includes(b.status)) return json({ error: "status must be PASS | FAIL | HOLD" }, { status: 400 });
  const gate = await store.gate.set(b.status, b.by ?? actorOf(req), b.reason ?? "");
  return json({ gate });
}
