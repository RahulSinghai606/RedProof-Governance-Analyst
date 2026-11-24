// GET /api/approvals/:id — one approval.  POST /api/approvals/:id { approved: boolean, by? } — decide it.
// The decision is published on the bus (approval_result) and unblocks store.approvals.wait() in the voice server.
import { actorOf, body, guardRole, json } from "@/lib/api";
import { store } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const a = await store.approvals.get(id);
  if (!a) return json({ error: "not_found" }, { status: 404 });
  return json({ approval: a });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = guardRole(req, "approve");
  if (denied) return denied;
  const { id } = await ctx.params;
  const b = await body<{ approved: boolean; by: string }>(req);
  if (typeof b.approved !== "boolean") return json({ error: "`approved` (boolean) is required" }, { status: 400 });
  const existing = await store.approvals.get(id);
  if (!existing) return json({ error: "not_found" }, { status: 404 });
  if (existing.status !== "pending") return json({ error: "already_resolved", approval: existing }, { status: 409 });
  const a = await store.approvals.resolve(id, b.approved, b.by ?? actorOf(req));
  return json({ approval: a });
}
