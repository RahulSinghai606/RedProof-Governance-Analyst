// GET /api/approvals?status=pending|approved|denied|expired|resolved — human-in-the-loop queue.
// POST /api/approvals — create an escalation { sessionId, callId, summary, tool?, args?, risk?, ruleId?, rule?, slaMs? }.
import { body, json } from "@/lib/api";
import type { Approval } from "@/lib/domain";
import { store } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const status = new URL(req.url).searchParams.get("status") as Approval["status"] | "resolved" | null;
  const approvals = await store.approvals.list({ status: status ?? undefined, limit: 200 });
  const pending = (await store.approvals.list({ status: "pending" })).length;
  return json({ approvals, pending, now: Date.now() });
}

export async function POST(req: Request) {
  const b = await body<Parameters<typeof store.approvals.create>[0]>(req);
  if (!b.sessionId || !b.callId || !b.summary) return json({ error: "sessionId, callId and summary are required" }, { status: 400 });
  const a = await store.approvals.create(b as Parameters<typeof store.approvals.create>[0]);
  return json({ approval: a }, { status: 201 });
}
